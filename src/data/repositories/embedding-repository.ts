import type { DatabaseExecutor } from '@/data/database/executor';
import { nowIsoString } from '@/utils/date';
import {
  computeEmbeddingContentHash,
  estimateTokens,
  prepareEmbeddingText,
} from '@/utils/hash';
import type {
  EmbeddingCandidateItem,
  EmbeddingRecord,
  EmbeddingRepository,
  EmbeddingStatus,
  EmbeddingStatusCounts,
  ReadyVectorRow,
  RepositoryDependencies,
} from './types';

type EmbeddingRow = {
  item_id: string;
  model_key: string;
  dimensions: number;
  content_hash: string;
  vector: Uint8Array | null;
  status: EmbeddingStatus;
  retry_count: number;
  last_error: string | null;
  next_retry_at: string | null;
  updated_at: string;
};

type ItemWithEmbeddingJoinRow = {
  id: string;
  name: string;
  description: string | null;
  model_key: string | null;
  content_hash: string | null;
  status: EmbeddingStatus | null;
  retry_count: number | null;
  next_retry_at: string | null;
};

type ItemKeywordNameRow = {
  item_id: string;
  name: string;
};

type ReadyVectorDbRow = {
  item_id: string;
  model_key: string;
  dimensions: number;
  vector: Uint8Array;
};

function sanitizeErrorText(message: string): string {
  const trimmed = message.trim();
  if (trimmed.length === 0) {
    return 'Unknown embedding error.';
  }
  return trimmed.slice(0, 240);
}

function normalizeVectorBytes(raw: Uint8Array | null): Uint8Array | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (raw instanceof Uint8Array) {
    return raw;
  }
  return new Uint8Array(raw as ArrayLike<number>);
}

function mapEmbeddingRow(row: EmbeddingRow): EmbeddingRecord {
  return {
    itemId: row.item_id,
    modelKey: row.model_key,
    dimensions: row.dimensions,
    contentHash: row.content_hash,
    vector: normalizeVectorBytes(row.vector),
    status: row.status,
    retryCount: row.retry_count,
    lastError: row.last_error,
    nextRetryAt: row.next_retry_at,
    updatedAt: row.updated_at,
  };
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

async function fetchKeywordNamesByItemIds(
  executor: DatabaseExecutor,
  itemIds: readonly string[]
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (itemIds.length === 0) {
    return map;
  }

  const chunkSize = 400;
  for (let start = 0; start < itemIds.length; start += chunkSize) {
    const slice = itemIds.slice(start, start + chunkSize);
    const rows = await executor.getAll<ItemKeywordNameRow>(
      `SELECT ik.item_id, k.name
       FROM item_keywords ik
       INNER JOIN keywords k ON k.id = ik.keyword_id
       WHERE ik.item_id IN (${placeholders(slice.length)});`,
      slice
    );

    for (const row of rows) {
      const existing = map.get(row.item_id) ?? [];
      existing.push(row.name);
      map.set(row.item_id, existing);
    }
  }

  return map;
}

export function createEmbeddingRepository(
  executor: DatabaseExecutor,
  deps: RepositoryDependencies = {}
): EmbeddingRepository {
  const now = deps.now ?? nowIsoString;

  return {
    async getByItemId(itemId) {
      const row = await executor.getFirst<EmbeddingRow>(
        'SELECT * FROM item_embeddings WHERE item_id = ?;',
        [itemId]
      );
      return row ? mapEmbeddingRow(row) : null;
    },

    async markPending({ itemId, modelKey, dimensions, contentHash }) {
      const updatedAt = now();
      await executor.run(
        `INSERT INTO item_embeddings (
           item_id,
           model_key,
           dimensions,
           content_hash,
           vector,
           status,
           retry_count,
           last_error,
           next_retry_at,
           updated_at
         ) VALUES (?, ?, ?, ?, NULL, 'pending', 0, NULL, NULL, ?)
         ON CONFLICT(item_id) DO UPDATE SET
           model_key = excluded.model_key,
           dimensions = excluded.dimensions,
           content_hash = excluded.content_hash,
           vector = NULL,
           status = 'pending',
           retry_count = 0,
           last_error = NULL,
           next_retry_at = NULL,
           updated_at = excluded.updated_at;`,
        [itemId, modelKey, dimensions, contentHash, updatedAt]
      );
    },

    async saveReadyVector({ itemId, modelKey, dimensions, contentHash, vector }) {
      if (vector.byteLength !== dimensions * 4) {
        throw new Error(
          `Vector byte length (${vector.byteLength}) does not match dimensions * 4 (${dimensions * 4}).`
        );
      }
      const updatedAt = now();
      await executor.run(
        `INSERT INTO item_embeddings (
           item_id,
           model_key,
           dimensions,
           content_hash,
           vector,
           status,
           retry_count,
           last_error,
           next_retry_at,
           updated_at
         ) VALUES (?, ?, ?, ?, ?, 'ready', 0, NULL, NULL, ?)
         ON CONFLICT(item_id) DO UPDATE SET
           model_key = excluded.model_key,
           dimensions = excluded.dimensions,
           content_hash = excluded.content_hash,
           vector = excluded.vector,
           status = 'ready',
           retry_count = 0,
           last_error = NULL,
           next_retry_at = NULL,
           updated_at = excluded.updated_at;`,
        [itemId, modelKey, dimensions, contentHash, vector, updatedAt]
      );
    },

    async markRetryableFailure({
      itemId,
      modelKey,
      dimensions,
      contentHash,
      retryCount,
      lastError,
      nextRetryAt,
    }) {
      const updatedAt = now();
      await executor.run(
        `INSERT INTO item_embeddings (
           item_id,
           model_key,
           dimensions,
           content_hash,
           vector,
           status,
           retry_count,
           last_error,
           next_retry_at,
           updated_at
         ) VALUES (?, ?, ?, ?, NULL, 'pending', ?, ?, ?, ?)
         ON CONFLICT(item_id) DO UPDATE SET
           model_key = excluded.model_key,
           dimensions = excluded.dimensions,
           content_hash = excluded.content_hash,
           vector = NULL,
           status = 'pending',
           retry_count = excluded.retry_count,
           last_error = excluded.last_error,
           next_retry_at = excluded.next_retry_at,
           updated_at = excluded.updated_at;`,
        [
          itemId,
          modelKey,
          dimensions,
          contentHash,
          Math.max(0, Math.floor(retryCount)),
          sanitizeErrorText(lastError),
          nextRetryAt,
          updatedAt,
        ]
      );
    },

    async markFailed({
      itemId,
      modelKey,
      dimensions,
      contentHash,
      retryCount,
      lastError,
    }) {
      const updatedAt = now();
      await executor.run(
        `INSERT INTO item_embeddings (
           item_id,
           model_key,
           dimensions,
           content_hash,
           vector,
           status,
           retry_count,
           last_error,
           next_retry_at,
           updated_at
         ) VALUES (?, ?, ?, ?, NULL, 'failed', ?, ?, NULL, ?)
         ON CONFLICT(item_id) DO UPDATE SET
           model_key = excluded.model_key,
           dimensions = excluded.dimensions,
           content_hash = excluded.content_hash,
           vector = NULL,
           status = 'failed',
           retry_count = excluded.retry_count,
           last_error = excluded.last_error,
           next_retry_at = NULL,
           updated_at = excluded.updated_at;`,
        [
          itemId,
          modelKey,
          dimensions,
          contentHash,
          Math.max(0, Math.floor(retryCount)),
          sanitizeErrorText(lastError),
          updatedAt,
        ]
      );
    },

    async listEligibleCandidates({ modelKey, nowIso, limit }) {
      const safeLimit = Math.max(1, Math.floor(limit));
      const rows = await executor.getAll<ItemWithEmbeddingJoinRow>(
        `SELECT
           i.id,
           i.name,
           i.description,
           e.model_key,
           e.content_hash,
           e.status,
           e.retry_count,
           e.next_retry_at
         FROM items i
         LEFT JOIN item_embeddings e ON e.item_id = i.id
         WHERE e.item_id IS NULL
            OR e.model_key != ?
            OR (e.status = 'pending' AND (e.next_retry_at IS NULL OR e.next_retry_at <= ?))
         ORDER BY
           CASE
             WHEN e.item_id IS NULL THEN 0
             WHEN e.model_key != ? THEN 1
             ELSE 2
           END ASC,
           COALESCE(e.updated_at, i.updated_at) ASC,
           i.id ASC
         LIMIT ?;`,
        [modelKey, nowIso, modelKey, safeLimit]
      );

      if (rows.length === 0) {
        return [];
      }

      const keywordsByItemId = await fetchKeywordNamesByItemIds(
        executor,
        rows.map((r) => r.id)
      );

      const candidates: EmbeddingCandidateItem[] = [];
      for (const row of rows) {
        candidates.push({
          id: row.id,
          name: row.name,
          description: row.description,
          keywords: keywordsByItemId.get(row.id) ?? [],
          existingStatus: row.status,
          existingModelKey: row.model_key,
          existingContentHash: row.content_hash,
          retryCount: row.retry_count ?? 0,
          nextRetryAt: row.next_retry_at,
        });
      }

      return candidates;
    },

    async getDeltaBreakdown(modelKey) {
      const rows = await executor.getAll<ItemWithEmbeddingJoinRow>(
        `SELECT
           i.id,
           i.name,
           i.description,
           e.model_key,
           e.content_hash,
           e.status,
           e.retry_count,
           e.next_retry_at
         FROM items i
         LEFT JOIN item_embeddings e ON e.item_id = i.id;`
      );

      const keywordsByItemId = await fetchKeywordNamesByItemIds(
        executor,
        rows.map((r) => r.id)
      );

      let indexedActive = 0;
      let pendingActive = 0;
      let failedActive = 0;
      let unindexed = 0;
      let contentChanged = 0;
      let modelChanged = 0;
      let estimatedDeltaTokens = 0;

      for (const row of rows) {
        const keywords = keywordsByItemId.get(row.id) ?? [];
        const text = prepareEmbeddingText({
          name: row.name,
          description: row.description,
          keywords,
        });

        if (row.model_key === null || row.status === null) {
          unindexed += 1;
          estimatedDeltaTokens += estimateTokens(text);
          continue;
        }

        if (row.model_key !== modelKey) {
          modelChanged += 1;
          estimatedDeltaTokens += estimateTokens(text);
          continue;
        }

        const currentHash = computeEmbeddingContentHash(modelKey, text);
        if (row.status === 'ready') {
          if (row.content_hash === currentHash) {
            indexedActive += 1;
          } else {
            contentChanged += 1;
            estimatedDeltaTokens += estimateTokens(text);
          }
        } else if (row.status === 'pending') {
          pendingActive += 1;
          estimatedDeltaTokens += estimateTokens(text);
        } else {
          failedActive += 1;
        }
      }

      return {
        totalItems: rows.length,
        indexedActive,
        pendingActive,
        failedActive,
        unindexed,
        contentChanged,
        modelChanged,
        estimatedDeltaTokens,
      };
    },

    async listReadyVectorsPage({ modelKey, dimensions, limit, offset }) {
      const safeLimit = Math.max(1, Math.floor(limit));
      const safeOffset = Math.max(0, Math.floor(offset));

      const rows = await executor.getAll<ReadyVectorDbRow>(
        `SELECT item_id, model_key, dimensions, vector
         FROM item_embeddings
         WHERE model_key = ?
           AND dimensions = ?
           AND status = 'ready'
           AND vector IS NOT NULL
           AND length(vector) = ?
         ORDER BY item_id ASC
         LIMIT ? OFFSET ?;`,
        [modelKey, dimensions, dimensions * 4, safeLimit, safeOffset]
      );

      return rows.map((row) => ({
        itemId: row.item_id,
        modelKey: row.model_key,
        dimensions: row.dimensions,
        vector: normalizeVectorBytes(row.vector) as Uint8Array,
      }));
    },

    async getItemEmbeddingFields(itemId) {
      const row = await executor.getFirst<{
        name: string;
        description: string | null;
      }>('SELECT name, description FROM items WHERE id = ?;', [itemId]);
      if (!row) {
        return null;
      }

      const keywordRows = await executor.getAll<{ name: string }>(
        `SELECT k.name
         FROM item_keywords ik
         INNER JOIN keywords k ON k.id = ik.keyword_id
         WHERE ik.item_id = ?;`,
        [itemId]
      );

      return {
        name: row.name,
        description: row.description,
        keywords: keywordRows.map((k) => k.name),
      };
    },

    async retryFailed(modelKey) {
      const updatedAt = now();
      if (modelKey) {
        const result = await executor.run(
          `UPDATE item_embeddings
           SET status = 'pending',
               vector = NULL,
               retry_count = 0,
               last_error = NULL,
               next_retry_at = NULL,
               updated_at = ?
           WHERE status = 'failed' AND model_key = ?;`,
          [updatedAt, modelKey]
        );
        return result.changes;
      }

      const result = await executor.run(
        `UPDATE item_embeddings
         SET status = 'pending',
             vector = NULL,
             retry_count = 0,
             last_error = NULL,
             next_retry_at = NULL,
             updated_at = ?
         WHERE status = 'failed';`,
        [updatedAt]
      );
      return result.changes;
    },

    async deleteAll() {
      const result = await executor.run('DELETE FROM item_embeddings;');
      return result.changes;
    },
  };
}
