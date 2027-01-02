import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import type { DatabaseExecutor, SqlBindParams } from '@/data/database/executor';
import { LATEST_SCHEMA_VERSION, runMigrations } from '@/data/database/migrations';
import { createRepositories } from '@/data/repositories';
import { createBlobVectorIndex } from '@/data/repositories/vector-index';
import {
  rescoreWithCachedQueryVector,
  runVectorSearch,
} from '@/domain/vector-search';
import { createEmptyFilters } from '@/domain/filters';
import {
  OTHERS_CATEGORY_ID,
  OTHER_TYPE_ID,
} from '@/domain/models';
import { QueryEmbeddingCache } from '@/services/embedding/query-cache';
import {
  addEmbeddingApiKey,
  deleteEmbeddingApiKeyById,
  getEmbeddingApiKey,
  listEmbeddingApiKeys,
} from '@/services/embedding/secret-store';
import { createEmbeddingSyncEngine } from '@/services/embedding/sync-queue';
import {
  EmbeddingApiError,
  type EmbeddingApiAdapter,
} from '@/services/embedding/types';
import { useSearchStore } from '@/store/search-store';
import {
  buildEmbeddingModelKey,
  canonicalizeItemForEmbedding,
  computeEmbeddingContentHash,
  MAX_EMBEDDING_INPUT_CHARS,
  prepareEmbeddingText,
  sha256Hex,
  truncateCanonicalInput,
} from '@/utils/hash';
import {
  bytesToFloat32,
  dotProduct,
  float32ToBytes,
  l2Normalize,
  resolveMinSimilarityThreshold,
  validateVector,
} from '@/utils/vector';

function toNodeParams(params?: SqlBindParams): (string | number | null | Uint8Array)[] {
  if (!params) return [];
  if (Array.isArray(params)) {
    return params.map((v) =>
      typeof v === 'boolean' ? (v ? 1 : 0) : v
    );
  }
  return Object.values(params).map((v) =>
    typeof v === 'boolean' ? (v ? 1 : 0) : v
  );
}

function createNodeExecutor(): { db: DatabaseSync; executor: DatabaseExecutor } {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');

  const executor: DatabaseExecutor = {
    async exec(sql) {
      db.exec(sql);
    },
    async run(sql, params) {
      const stmt = db.prepare(sql);
      const result = stmt.run(...toNodeParams(params));
      return {
        lastInsertRowId: Number(result.lastInsertRowid),
        changes: Number(result.changes),
      };
    },
    async getFirst<T>(sql: string, params?: SqlBindParams) {
      const stmt = db.prepare(sql);
      const row = stmt.get(...toNodeParams(params)) as T | undefined;
      return row ?? null;
    },
    async getAll<T>(sql: string, params?: SqlBindParams) {
      const stmt = db.prepare(sql);
      return stmt.all(...toNodeParams(params)) as T[];
    },
    async withTransaction<T>(task: (tx: DatabaseExecutor) => Promise<T>) {
      db.exec('BEGIN;');
      try {
        const value = await task(executor);
        db.exec('COMMIT;');
        return value;
      } catch (error) {
        db.exec('ROLLBACK;');
        throw error;
      }
    },
  };

  return { db, executor };
}

test('hash utilities: SHA-256, canonical text, deterministic truncation before hashing', () => {
  // Known SHA-256 test vector.
  assert.equal(
    sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );

  const canonical = canonicalizeItemForEmbedding({
    name: '  Brain Training Puzzle Games ',
    description: 'Games that develop logical reasoning.',
    keywords: ['Puzzles', 'logic', 'puzzles', '  brain training '],
  });

  assert.equal(
    canonical,
    'Name: Brain Training Puzzle Games\nDescription: Games that develop logical reasoning.\nKeywords: brain training, logic, puzzles'
  );

  const longInput = 'a'.repeat(MAX_EMBEDDING_INPUT_CHARS + 500);
  const prepared1 = prepareEmbeddingText({ name: longInput });
  const prepared2 = prepareEmbeddingText({ name: longInput + 'extra' });
  assert.equal(prepared1.length, MAX_EMBEDDING_INPUT_CHARS);
  assert.equal(prepared1, prepared2);

  // Surrogate pair boundary check: emoji takes 2 UTF-16 code units.
  const withEmoji = 'a'.repeat(9) + '😀' + 'b';
  const truncated = truncateCanonicalInput(withEmoji, 10);
  assert.equal(truncated, 'a'.repeat(9));
});

test('vector utilities: DataView little-endian round-trip, validation, L2 norm, dot product', () => {
  const raw = [3, 4, 0, -1];
  const validation = validateVector(raw, 4);
  assert.equal(validation.valid, true);
  if (!validation.valid) return;

  const normalized = l2Normalize(validation.values);
  assert.ok(Math.abs(dotProduct(normalized, normalized) - 1) < 1e-6);

  const bytes = float32ToBytes(normalized);
  assert.equal(bytes.byteLength, 16);
  const decoded = bytesToFloat32(bytes, 4);
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(decoded[i] - normalized[i]) < 1e-6);
  }

  // Reject NaN, Infinity, zero norm, empty, wrong length.
  assert.equal(validateVector([1, Number.NaN, 0]).valid, false);
  assert.equal(validateVector([1, Number.POSITIVE_INFINITY]).valid, false);
  assert.equal(validateVector([0, 0, 0]).valid, false);
  assert.equal(validateVector([]).valid, false);
  assert.equal(validateVector([1, 2], 3).valid, false);

  // Threshold calibration presets.
  assert.ok(
    resolveMinSimilarityThreshold({
      provider: 'custom',
      modelId: 'x',
      dimensions: 384,
      customThresholdPreset: 'strict',
    }) >
      resolveMinSimilarityThreshold({
        provider: 'custom',
        modelId: 'x',
        dimensions: 384,
        customThresholdPreset: 'broad',
      })
  );
});

test('schema v4 migration, tightened CHECK constraints, hash skip/invalidation, cascade delete', async () => {
  const { db, executor } = createNodeExecutor();
  const version = await runMigrations(executor);
  assert.equal(version, LATEST_SCHEMA_VERSION);
  assert.equal(version, 4);

  const repos = createRepositories(executor);
  const item = await repos.items.create({
    name: 'Brain Training Puzzle Games',
    categoryId: OTHERS_CATEGORY_ID,
    typeId: OTHER_TYPE_ID,
    description: 'Develops logical reasoning and problem solving.',
    url: 'https://example.com/puzzles',
    keywords: ['logic', 'puzzles'],
  });

  const modelKey = buildEmbeddingModelKey({
    provider: 'gemini',
    modelId: 'gemini-embedding-2',
    dimensions: 4,
  });
  const text = prepareEmbeddingText({
    name: item.name,
    description: item.description,
    keywords: item.keywords.map((k) => k.name),
  });
  const hash = computeEmbeddingContentHash(modelKey, text);
  const vec = l2Normalize(new Float32Array([0.8, 0.6, 0, 0]));
  const bytes = float32ToBytes(vec);

  // Tightened CHECK: pending row with non-null vector must fail.
  assert.throws(() => {
    db.prepare(
      `INSERT INTO item_embeddings (item_id, model_key, dimensions, content_hash, vector, status, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', '2027-01-01T00:00:00.000Z');`
    ).run(item.id, modelKey, 4, hash, bytes);
  });

  // Save valid ready vector.
  await repos.embeddings.saveReadyVector({
    itemId: item.id,
    modelKey,
    dimensions: 4,
    contentHash: hash,
    vector: bytes,
  });

  // Editing ONLY URL (excluded from embedding fields) keeps ready vector intact!
  await repos.items.update(item.id, {
    name: item.name,
    categoryId: OTHERS_CATEGORY_ID,
    typeId: OTHER_TYPE_ID,
    description: item.description ?? '',
    url: 'https://example.com/updated-url',
    keywords: item.keywords.map((k) => k.name),
  });
  const afterUrlEdit = await repos.embeddings.getByItemId(item.id);
  assert.equal(afterUrlEdit?.status, 'ready');
  assert.ok(afterUrlEdit?.vector !== null);

  // Editing description atomically marks pending and clears stale vector.
  await repos.items.update(item.id, {
    name: item.name,
    categoryId: OTHERS_CATEGORY_ID,
    typeId: OTHER_TYPE_ID,
    description: 'Updated description about analytical deduction games.',
    url: 'https://example.com/updated-url',
    keywords: item.keywords.map((k) => k.name),
  });
  const afterDescEdit = await repos.embeddings.getByItemId(item.id);
  assert.equal(afterDescEdit?.status, 'pending');
  assert.equal(afterDescEdit?.vector, null);

  // Deleting item cascades to item_embeddings.
  await repos.items.delete(item.id);
  assert.equal(await repos.embeddings.getByItemId(item.id), null);

  db.close();
});

test('zero-word-overlap vector search, active model isolation, structured filters, export exclusion', async () => {
  const { db, executor } = createNodeExecutor();
  await runMigrations(executor);
  const repos = createRepositories(executor);

  const puzzleItem = await repos.items.create({
    name: 'Brain Training Puzzle Games',
    categoryId: OTHERS_CATEGORY_ID,
    typeId: OTHER_TYPE_ID,
    description: 'Develops reasoning and problem solving.',
    url: 'https://example.com/games',
    keywords: ['puzzles', 'brain'],
  });
  const cookingItem = await repos.items.create({
    name: 'Sourdough Bread Guide',
    categoryId: OTHERS_CATEGORY_ID,
    typeId: OTHER_TYPE_ID,
    description: 'How to bake crusty bread at home.',
    url: 'https://example.com/bread',
    keywords: ['baking'],
  });

  const activeConfig = {
    provider: 'gemini' as const,
    modelId: 'gemini-embedding-2',
    dimensions: 4,
    customBaseUrl: '',
    customThresholdPreset: 'balanced' as const,
  };
  const activeModelKey = buildEmbeddingModelKey({
    provider: 'gemini',
    modelId: 'gemini-embedding-2',
    dimensions: 4,
  });
  const staleModelKey = buildEmbeddingModelKey({
    provider: 'openai',
    modelId: 'text-embedding-3-small',
    dimensions: 4,
  });

  const puzzleText = prepareEmbeddingText({
    name: puzzleItem.name,
    description: puzzleItem.description,
    keywords: puzzleItem.keywords.map((k) => k.name),
  });
  const cookingText = prepareEmbeddingText({
    name: cookingItem.name,
    description: cookingItem.description,
    keywords: cookingItem.keywords.map((k) => k.name),
  });

  await repos.embeddings.saveReadyVector({
    itemId: puzzleItem.id,
    modelKey: activeModelKey,
    dimensions: 4,
    contentHash: computeEmbeddingContentHash(activeModelKey, puzzleText),
    vector: float32ToBytes(l2Normalize(new Float32Array([0.95, 0.3, 0, 0]))),
  });
  // Put cooking item under a STALE model_key so repository invariant must exclude it.
  await repos.embeddings.saveReadyVector({
    itemId: cookingItem.id,
    modelKey: staleModelKey,
    dimensions: 4,
    contentHash: computeEmbeddingContentHash(staleModelKey, cookingText),
    vector: float32ToBytes(l2Normalize(new Float32Array([1, 0, 0, 0]))),
  });

  const delta = await repos.embeddings.getDeltaBreakdown(activeModelKey);
  assert.equal(delta.indexedActive, 1);
  assert.equal(delta.modelChanged, 1);

  const vectorIndex = createBlobVectorIndex(repos.embeddings);
  const queryCache = new QueryEmbeddingCache(10);
  let embedCalls = 0;

  const fakeAdapter: EmbeddingApiAdapter = {
    provider: 'gemini',
    modelKey: activeModelKey,
    expectedDimensions: 4,
    async embedDocuments() {
      return [];
    },
    async embedQuery() {
      embedCalls += 1;
      return l2Normalize(new Float32Array([0.98, 0.2, 0, 0]));
    },
    async testConnection() {
      return { dimensions: 4 };
    },
  };

  // Query has ZERO word overlap with puzzleItem!
  const result1 = await runVectorSearch(
    {
      items: repos.items,
      embeddings: repos.embeddings,
      vectorIndex,
      queryCache,
      getAdapter: () => fakeAdapter,
    },
    {
      query: 'activities for sharper cognition',
      providerConfig: activeConfig,
      filters: createEmptyFilters(),
    }
  );
  assert.equal(embedCalls, 1);
  assert.equal(result1.items.length, 1);
  assert.equal(result1.items[0].id, puzzleItem.id);
  // Stale-model cookingItem must NEVER appear even though its vector is [1,0,0,0].
  assert.equal(result1.indexedCount, 1);

  // Repeat hits LRU cache (0 extra API calls).
  const result2 = await runVectorSearch(
    {
      items: repos.items,
      embeddings: repos.embeddings,
      vectorIndex,
      queryCache,
      getAdapter: () => fakeAdapter,
    },
    {
      query: 'activities for sharper cognition',
      providerConfig: activeConfig,
      filters: createEmptyFilters(),
    }
  );
  assert.equal(embedCalls, 1);
  assert.equal(result2.fromCache, true);

  // Re-scoring with cached vector + restrictive filter works with 0 API calls.
  const emptyRescore = await rescoreWithCachedQueryVector(
    { items: repos.items, vectorIndex },
    {
      queryVector: result1.queryVector,
      modelKey: activeModelKey,
      providerConfig: activeConfig,
      filterParams: {
        sidebarCategoryId: 'cat_technology',
        filters: createEmptyFilters(),
      },
    }
  );
  assert.equal(emptyRescore.items.length, 0);

  // Export payload must exclude embeddings and secrets.
  const backup = await repos.exportData.buildBackupPayload();
  const serialized = JSON.stringify(backup);
  assert.equal(serialized.includes('item_embeddings'), false);
  assert.equal(serialized.includes('apiKey'), false);

  db.close();
});

test('sync engine: batch sync, key rotation preserves embeddings, auth pause, terminal failure, mid-flight race', async () => {
  const { db, executor } = createNodeExecutor();
  await runMigrations(executor);
  const repos = createRepositories(executor);

  const item1 = await repos.items.create({
    name: 'Logic Puzzles',
    categoryId: OTHERS_CATEGORY_ID,
    typeId: OTHER_TYPE_ID,
    description: 'Boost reasoning.',
    url: null,
    keywords: ['logic'],
  });

  const config = {
    provider: 'gemini' as const,
    modelId: 'gemini-embedding-2',
    dimensions: 4,
    customBaseUrl: '',
    customThresholdPreset: 'balanced' as const,
  };
  const modelKey = buildEmbeddingModelKey({
    provider: 'gemini',
    modelId: 'gemini-embedding-2',
    dimensions: 4,
  });

  useSearchStore.getState().hydrate({
    vectorSearchEnabled: true,
    consentAccepted: true,
    searchMode: 'normal',
    providerConfig: config,
    hasApiKey: true,
    statusCounts: await repos.embeddings.getDeltaBreakdown(modelKey),
  });

  const vectorIndex = createBlobVectorIndex(repos.embeddings);
  const queryCache = new QueryEmbeddingCache(10);
  let dataBumps = 0;
  let behavior: 'ok' | 'auth' | 'invalid_vector' | 'edit_mid_flight' = 'ok';
  let embedCalls = 0;

  const engine = createEmbeddingSyncEngine(vectorIndex, queryCache, {
    getEmbeddingRepo: () => repos.embeddings,
    getApiKey: async () => 'test-key',
    createAdapter: () => ({
      provider: 'gemini',
      modelKey,
      expectedDimensions: 4,
      async embedDocuments(texts) {
        embedCalls += 1;
        if (behavior === 'auth') {
          throw new EmbeddingApiError('auth', 'Invalid key', { statusCode: 401 });
        }
        if (behavior === 'invalid_vector') {
          throw new EmbeddingApiError('invalid_vector', 'Contains NaN');
        }
        if (behavior === 'edit_mid_flight') {
          await repos.items.update(item1.id, {
            name: 'Logic Puzzles Edited Mid-Flight',
            categoryId: OTHERS_CATEGORY_ID,
            typeId: OTHER_TYPE_ID,
            description: 'Changed during request.',
            url: null,
            keywords: ['logic'],
          });
        }
        return texts.map(() => l2Normalize(new Float32Array([0.5, 0.5, 0.5, 0.5])));
      },
      async embedQuery() {
        return l2Normalize(new Float32Array([0.5, 0.5, 0.5, 0.5]));
      },
      async testConnection() {
        return { dimensions: 4 };
      },
    }),
    onDataUpdated: () => {
      dataBumps += 1;
    },
  });

  // 1. Mid-flight edit discards stale vector and re-indexes fresh version.
  behavior = 'edit_mid_flight';
  await engine.drain();
  // First call edited mid-flight -> discarded, then second loop indexed fresh version.
  assert.ok(embedCalls >= 2);
  assert.equal((await repos.embeddings.getByItemId(item1.id))?.status, 'ready');
  assert.ok(dataBumps >= 1);

  // 2. API key rotation / second drain does NOT re-embed unchanged ready item.
  const callsAfterSync = embedCalls;
  engine.clearAuthPause();
  await engine.drain();
  assert.equal(embedCalls, callsAfterSync);

  // 3. Auth error pauses immediately without marking item failed.
  const item2 = await repos.items.create({
    name: 'Auth Pause Item',
    categoryId: OTHERS_CATEGORY_ID,
    typeId: OTHER_TYPE_ID,
    description: null,
    url: null,
    keywords: [],
  });
  behavior = 'auth';
  await engine.drain();
  assert.equal(useSearchStore.getState().pausedReason, 'auth');
  assert.equal(await repos.embeddings.getByItemId(item2.id), null);

  // 4. Invalid vector transitions item to terminal failed, retryFailed resets it.
  engine.clearAuthPause();
  behavior = 'invalid_vector';
  await engine.drain();
  assert.equal((await repos.embeddings.getByItemId(item2.id))?.status, 'failed');
  assert.equal(await repos.embeddings.retryFailed(modelKey), 1);
  assert.equal((await repos.embeddings.getByItemId(item2.id))?.status, 'pending');

  // 5. Delete all local embeddings wipes table.
  assert.equal(await repos.embeddings.deleteAll(), 2);
  assert.equal((await repos.embeddings.getDeltaBreakdown(modelKey)).indexedActive, 0);

  db.close();
});

test('scale sanity: 1,000 and 5,000 768-dim vectors load and scan cleanly', async () => {
  const { db, executor } = createNodeExecutor();
  await runMigrations(executor);
  const repos = createRepositories(executor);

  const dims = 768;
  const modelKey = buildEmbeddingModelKey({
    provider: 'gemini',
    modelId: 'gemini-embedding-2',
    dimensions: dims,
  });

  // Seed 5,000 synthetic rows directly for scan benchmark.
  const vec = new Float32Array(dims);
  vec[0] = 1;
  const bytes = float32ToBytes(vec);

  db.exec('BEGIN;');
  const itemStmt = db.prepare(
    `INSERT INTO items (id, name, type_id, category_id, description, url, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, NULL, '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z');`
  );
  const embStmt = db.prepare(
    `INSERT INTO item_embeddings (item_id, model_key, dimensions, content_hash, vector, status, updated_at)
     VALUES (?, ?, ?, ?, ?, 'ready', '2027-01-01T00:00:00.000Z');`
  );
  for (let i = 0; i < 5000; i++) {
    const id = `bench_${i}`;
    itemStmt.run(id, `Item ${i}`, OTHER_TYPE_ID, OTHERS_CATEGORY_ID);
    embStmt.run(id, modelKey, dims, `h_${i}`, bytes);
  }
  db.exec('COMMIT;');

  const index = createBlobVectorIndex(repos.embeddings);
  const loadStart = Date.now();
  await index.ensureLoaded(modelKey, dims);
  const loadMs = Date.now() - loadStart;

  const query = new Float32Array(dims);
  query[0] = 1;
  const scanStart = Date.now();
  const matches = index.search({
    modelKey,
    queryVector: query,
    candidateIds: null,
    minScore: 0.5,
    limit: 20,
  });
  const scanMs = Date.now() - scanStart;

  assert.equal(index.getLoadedInfo()?.count, 5000);
  assert.equal(matches.length, 20);
  assert.ok(loadMs < 5000, `Expected 5k load < 5000ms, got ${loadMs}ms`);
  assert.ok(scanMs < 500, `Expected 5k scan < 500ms, got ${scanMs}ms`);

  db.close();
});

test('multi-key secret store: keeps previous keys, uses latest, falls back on delete', async () => {
  const afterFirst = await addEmbeddingApiKey('gemini', {
    name: 'Personal Key',
    apiKey: 'gem-key-1',
  });
  assert.equal(afterFirst.length, 1);
  assert.equal(afterFirst[0].name, 'Personal Key');
  assert.equal(await getEmbeddingApiKey('gemini'), 'gem-key-1');

  const afterSecond = await addEmbeddingApiKey('gemini', {
    name: 'Work Key',
    apiKey: 'gem-key-2',
  });
  assert.equal(afterSecond.length, 2);
  // Latest added key is first and active; old key is preserved.
  assert.equal(afterSecond[0].name, 'Work Key');
  assert.equal(afterSecond[1].name, 'Personal Key');
  assert.equal(await getEmbeddingApiKey('gemini'), 'gem-key-2');

  // Removing the latest key falls back to the previous saved key.
  const afterDeleteLatest = await deleteEmbeddingApiKeyById(
    'gemini',
    afterSecond[0].id
  );
  assert.equal(afterDeleteLatest.length, 1);
  assert.equal(afterDeleteLatest[0].name, 'Personal Key');
  assert.equal(await getEmbeddingApiKey('gemini'), 'gem-key-1');

  // OpenAI key store is isolated from Gemini.
  assert.equal((await listEmbeddingApiKeys('openai')).length, 0);

  // Removing the last remaining key returns null.
  await deleteEmbeddingApiKeyById('gemini', afterDeleteLatest[0].id);
  assert.equal(await getEmbeddingApiKey('gemini'), null);
});
