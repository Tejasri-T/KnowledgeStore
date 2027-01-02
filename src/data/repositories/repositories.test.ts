import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, it } from 'node:test';

import type { DatabaseExecutor, SqlBindParams, SqlBindValue } from '@/data/database/executor';
import { LATEST_SCHEMA_VERSION, runMigrations } from '@/data/database/migrations';
import { createRepositories, type Repositories } from '@/data/repositories';
import { createEmptyFilters } from '@/domain/filters';
import { OTHERS_CATEGORY_ID, OTHER_TYPE_ID } from '@/domain/models';
import { RepositoryError } from '@/domain/validation';
import { formatLocalDateKey } from '@/utils/date';

import type { SQLInputValue } from 'node:sqlite';

function toNodeValue(value: SqlBindValue): SQLInputValue {
  return typeof value === 'boolean' ? (value ? 1 : 0) : value;
}

function createNodeExecutor(db: DatabaseSync): DatabaseExecutor {
  const toNamed = (params: Record<string, SqlBindValue>) => {
    const out: Record<string, SQLInputValue> = {};
    for (const [k, v] of Object.entries(params)) {
      out[k] = toNodeValue(v);
    }
    return out;
  };

  const executor: DatabaseExecutor = {
    async exec(sql) {
      db.exec(sql);
    },
    async run(sql, params?: SqlBindParams) {
      const stmt = db.prepare(sql);
      const info =
        params === undefined
          ? stmt.run()
          : Array.isArray(params)
            ? stmt.run(...params.map(toNodeValue))
            : stmt.run(toNamed(params));
      return {
        lastInsertRowId: Number(info.lastInsertRowid),
        changes: Number(info.changes),
      };
    },
    async getFirst<T>(sql: string, params?: SqlBindParams) {
      const stmt = db.prepare(sql);
      const row =
        params === undefined
          ? stmt.get()
          : Array.isArray(params)
            ? stmt.get(...params.map(toNodeValue))
            : stmt.get(toNamed(params));
      return (row as T | undefined) ?? null;
    },
    async getAll<T>(sql: string, params?: SqlBindParams) {
      const stmt = db.prepare(sql);
      const rows =
        params === undefined
          ? stmt.all()
          : Array.isArray(params)
            ? stmt.all(...params.map(toNodeValue))
            : stmt.all(toNamed(params));
      return rows as T[];
    },
    async withTransaction<T>(task: (tx: DatabaseExecutor) => Promise<T>) {
      db.exec('BEGIN IMMEDIATE;');
      try {
        const result = await task(executor);
        db.exec('COMMIT;');
        return result;
      } catch (error) {
        db.exec('ROLLBACK;');
        throw error;
      }
    },
  };

  return executor;
}

describe('SQLite repositories integration', () => {
  let db: DatabaseSync;
  let exec: DatabaseExecutor;
  let repos: Repositories;
  let idSeq = 0;
  let timeSeq = 0;

  const nextId = () => `id_${++idSeq}`;
  const nextTime = () =>
    new Date(Date.UTC(2026, 5, 15, 10, 0, ++timeSeq)).toISOString();

  beforeEach(async () => {
    idSeq = 0;
    timeSeq = 0;
    db = new DatabaseSync(':memory:');
    exec = createNodeExecutor(db);
    await exec.exec('PRAGMA foreign_keys = ON;');
    await runMigrations(exec);
    repos = createRepositories(exec, { generateId: nextId, now: nextTime });
  });

  it('manages categories, rejects duplicates/invalid parents, protects Others, and reassigns on delete', async () => {
    const custom = await repos.categories.create({ name: 'Cooking' });
    assert.equal(custom.parentId, OTHERS_CATEGORY_ID);
    assert.equal(custom.isPredefined, false);

    // Main (top-level) category creation via parentId: null
    const main = await repos.categories.create({
      name: 'Finance',
      parentId: null,
    });
    assert.equal(main.parentId, null);
    assert.equal(main.isPredefined, false);
    await repos.categories.delete(main.id);

    // Case-insensitive duplicate rejection
    await assert.rejects(
      () => repos.categories.create({ name: '  cooking ' }),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'DUPLICATE_NAME'
    );

    // Nesting under non-Others rejected
    await assert.rejects(
      () =>
        repos.categories.create({ name: 'Baking', parentId: 'cat_technology' }),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'INVALID_PARENT'
    );

    // Casing-only rename allowed
    const renamed = await repos.categories.rename(custom.id, 'COOKING');
    assert.equal(renamed.name, 'COOKING');

    // Protected fallback cannot be renamed or deleted
    await assert.rejects(
      () => repos.categories.rename(OTHERS_CATEGORY_ID, 'Misc'),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'PROTECTED_FALLBACK'
    );
    await assert.rejects(
      () => repos.categories.delete(OTHERS_CATEGORY_ID),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'PROTECTED_FALLBACK'
    );

    // Deleting a predefined non-fallback category reassigns items to Others
    await repos.items.create({
      name: 'TypeScript Handbook',
      typeId: 'type_website',
      categoryId: 'cat_technology',
    });
    assert.equal(await repos.categories.countItems('cat_technology'), 1);

    const deletion = await repos.categories.delete('cat_technology');
    assert.equal(deletion.reassignedItemCount, 1);
    assert.equal(deletion.fallbackId, OTHERS_CATEGORY_ID);
    assert.equal(await repos.categories.countItems(OTHERS_CATEGORY_ID), 1);
  });

  it('manages types, rejects duplicates, protects Other, and reassigns on delete', async () => {
    const podcast = await repos.types.create({ name: 'Podcast' });
    await assert.rejects(
      () => repos.types.create({ name: 'podcast' }),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'DUPLICATE_NAME'
    );

    await assert.rejects(
      () => repos.types.rename(OTHER_TYPE_ID, 'Misc'),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'PROTECTED_FALLBACK'
    );
    await assert.rejects(
      () => repos.types.delete(OTHER_TYPE_ID),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'PROTECTED_FALLBACK'
    );

    await repos.items.create({
      name: 'Syntax FM',
      typeId: podcast.id,
      categoryId: 'cat_technology',
    });

    const deletion = await repos.types.delete(podcast.id);
    assert.equal(deletion.reassignedItemCount, 1);
    assert.equal(deletion.fallbackId, OTHER_TYPE_ID);
    assert.equal(await repos.types.countItems(OTHER_TYPE_ID), 1);
  });

  it('keeps keywords and items_fts synced across create, update, rollback, and delete', async () => {
    const created = await repos.items.create({
      name: 'Python Decorators',
      typeId: 'type_article',
      categoryId: 'cat_technology',
      description: 'Guide to foo-bar wrappers and C++ bridges',
      url: 'https://example.com/python',
      keywords: ['Python', 'Decorators', 'python'],
    });
    assert.equal(created.keywords.length, 2);

    // Search prefix AND + special characters
    assert.equal(
      (await repos.items.query({ search: 'pyth decor' })).length,
      1
    );
    assert.equal(
      (await repos.items.query({ search: 'foo-bar' })).length,
      1
    );
    assert.equal((await repos.items.query({ search: 'C++' })).length, 1);
    assert.equal((await repos.items.query({ search: 'C#' })).length, 0);
    assert.equal((await repos.items.query({ search: '"test"' })).length, 0);
    assert.equal((await repos.items.query({ search: '()' })).length, 0);

    // Update preserves createdAt, changes updatedAt, updates FTS, prunes orphan keywords
    const updated = await repos.items.update(created.id, {
      name: 'SQLite FTS5 Notes',
      typeId: 'type_note',
      categoryId: 'cat_education_learning',
      description: 'Full-text indexing guide',
      keywords: ['SQLite'],
    });
    assert.equal(updated.createdAt, created.createdAt);
    assert.notEqual(updated.updatedAt, created.updatedAt);
    assert.equal((await repos.items.query({ search: 'decorators' })).length, 0);
    assert.equal((await repos.items.query({ search: 'sqlite' })).length, 1);
    assert.deepEqual(
      (await repos.items.listKeywords()).map((k) => k.name),
      ['SQLite']
    );

    // Rollback on invalid FK leaves item, keywords, and FTS intact
    await assert.rejects(
      () =>
        repos.items.update(created.id, {
          name: 'Should Rollback',
          typeId: 'missing_type',
          categoryId: 'cat_education_learning',
          keywords: ['Broken'],
        }),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'VALIDATION'
    );
    const intact = await repos.items.getById(created.id);
    assert.equal(intact?.name, 'SQLite FTS5 Notes');
    assert.equal((await repos.items.query({ search: 'sqlite' })).length, 1);
    assert.deepEqual(
      (await repos.items.listKeywords()).map((k) => k.name),
      ['SQLite']
    );

    // Delete removes item, FTS entry, and orphaned keyword
    assert.equal(await repos.items.delete(created.id), true);
    assert.equal(await repos.items.delete(created.id), false);
    assert.equal((await repos.items.query({ search: 'sqlite' })).length, 0);
    assert.equal((await repos.items.listKeywords()).length, 0);
  });

  it('filters FTS5 candidates by exact case-insensitive symbol tokens (e.g. C++ vs C vs C#)', async () => {
    await repos.items.create({
      name: 'Learn C Programming',
      typeId: 'type_article',
      categoryId: 'cat_technology',
      description: 'Pointers and memory basics in C',
    });
    await repos.items.create({
      name: 'Modern Systems Guide',
      typeId: 'type_article',
      categoryId: 'cat_technology',
      description: 'Templates and RAII in C++20',
    });
    await repos.items.create({
      name: 'Dotnet Basics',
      typeId: 'type_article',
      categoryId: 'cat_technology',
      keywords: ['C#'],
    });

    assert.deepEqual(
      (await repos.items.query({ search: 'c++' })).map((i) => i.name),
      ['Modern Systems Guide']
    );
    assert.deepEqual(
      (await repos.items.query({ search: 'C#' })).map((i) => i.name),
      ['Dotnet Basics']
    );
    assert.deepEqual(
      (await repos.items.query({ search: 'c' })).map((i) => i.name).sort(),
      ['Dotnet Basics', 'Learn C Programming', 'Modern Systems Guide']
    );
    assert.deepEqual(
      (await repos.items.query({ search: 'c++ dotnet' })).map((i) => i.name),
      []
    );
  });

  it('supports combined filters, sidebar override, inclusive date range, and deterministic sort', async () => {
    // Force identical timestamps to verify deterministic id ASC tie-breaker
    const fixedTime = new Date(2026, 5, 15, 12, 0, 0, 0).toISOString();
    const fixedRepos = createRepositories(exec, {
      generateId: nextId,
      now: () => fixedTime,
    });

    const a = await fixedRepos.items.create({
      name: 'Alpha',
      typeId: 'type_movie',
      categoryId: 'cat_entertainment',
      keywords: ['scifi'],
    });
    const b = await fixedRepos.items.create({
      name: 'Beta',
      typeId: 'type_anime',
      categoryId: 'cat_entertainment',
      keywords: ['scifi', 'drama'],
    });
    await fixedRepos.items.create({
      name: 'Gamma',
      typeId: 'type_article',
      categoryId: 'cat_technology',
      keywords: ['rust'],
    });

    // Deterministic tie-breaker (id ASC) for identical timestamps
    const newest = await fixedRepos.items.query({
      filters: { ...createEmptyFilters(), sort: 'newest' },
    });
    assert.deepEqual(
      newest.map((i) => i.name),
      ['Alpha', 'Beta', 'Gamma']
    );

    // Sidebar override: viewing Technology, applying Entertainment returns Entertainment items
    const overridden = await fixedRepos.items.query({
      sidebarCategoryId: 'cat_technology',
      filters: {
        ...createEmptyFilters(),
        categoryIds: ['cat_entertainment'],
        typeIds: ['type_movie', 'type_anime'],
      },
    });
    assert.deepEqual(
      overridden.map((i) => i.id),
      [a.id, b.id]
    );

    // Inclusive local-day boundary check
    const localDayKey = formatLocalDateKey(new Date(fixedTime));
    const inRange = await fixedRepos.items.query({
      filters: {
        ...createEmptyFilters(),
        dateFrom: localDayKey,
        dateTo: localDayKey,
      },
    });
    assert.equal(inRange.length, 3);
  });

  it('defaults omitted typeId and categoryId to Other and Others on create and update', async () => {
    const created = await repos.items.create({
      name: 'Quick Note',
    });
    assert.equal(created.typeId, OTHER_TYPE_ID);
    assert.equal(created.categoryId, OTHERS_CATEGORY_ID);

    const updated = await repos.items.update(created.id, {
      name: 'Updated Quick Note',
      typeId: '  ',
      categoryId: null,
    });
    assert.equal(updated.typeId, OTHER_TYPE_ID);
    assert.equal(updated.categoryId, OTHERS_CATEGORY_ID);
  });

  it('supports querying Others with or without custom subcategories', async () => {
    const subCat = await repos.categories.create({
      name: 'Cooking',
      parentId: OTHERS_CATEGORY_ID,
    });
    await repos.items.create({
      name: 'Direct Other Item',
      typeId: OTHER_TYPE_ID,
      categoryId: OTHERS_CATEGORY_ID,
    });
    await repos.items.create({
      name: 'Pasta Recipe',
      typeId: OTHER_TYPE_ID,
      categoryId: subCat.id,
    });
    await repos.items.create({
      name: 'Tech Article',
      typeId: 'type_article',
      categoryId: 'cat_technology',
    });

    const allOthers = await repos.items.query({
      sidebarCategoryId: OTHERS_CATEGORY_ID,
      includeSubcategories: true,
    });
    assert.deepEqual(
      allOthers.map((i) => i.name).sort(),
      ['Direct Other Item', 'Pasta Recipe']
    );

    const directOnly = await repos.items.query({
      sidebarCategoryId: OTHERS_CATEGORY_ID,
      includeSubcategories: false,
    });
    assert.deepEqual(
      directOnly.map((i) => i.name),
      ['Direct Other Item']
    );
  });

  it('persists preferences and builds a versioned export payload', async () => {
    assert.equal(await repos.preferences.getThemePreference(), 'system');
    assert.equal(await repos.preferences.getViewMode(), 'grid');

    await repos.preferences.setThemePreference('dark');
    await repos.preferences.setViewMode('list');
    assert.equal(await repos.preferences.getThemePreference(), 'dark');
    assert.equal(await repos.preferences.getViewMode(), 'list');

    // Invalid stored value safely falls back
    await repos.preferences.set('theme', 'neon-pink');
    assert.equal(await repos.preferences.getThemePreference(), 'system');

    const savedItem = await repos.items.create({
      name: 'Saved Item',
      typeId: 'type_idea',
      categoryId: 'cat_ideas',
      keywords: ['backup'],
    });
    const backupCol = await repos.collections.create({
      name: 'Backup Collection',
      description: 'Exported list',
    });
    await repos.collections.addItem(backupCol.id, savedItem.id);

    const payload = await repos.exportData.buildBackupPayload();
    assert.equal(payload.schemaVersion, 2);
    assert.ok(payload.exportedAt.endsWith('Z'));
    assert.equal(payload.categories.length, 6);
    assert.equal(payload.types.length, 11);
    assert.equal(payload.items.length, 1);
    assert.deepEqual(payload.items[0].keywords, ['backup']);
    assert.equal(payload.collections.length, 1);
    assert.equal(payload.collections[0].name, 'Backup Collection');
    assert.equal(payload.collectionItems.length, 1);
    assert.equal(payload.collectionItems[0].collectionId, backupCol.id);
    assert.equal(payload.collectionItems[0].itemId, savedItem.id);
    assert.ok(payload.collectionItems[0].addedAt.endsWith('Z'));
    assert.equal(payload.preferences.view_mode, 'list');
  });

  it('upgrades an existing v1 database to v2 without losing data and enforces FK cascades', async () => {
    const v1Db = new DatabaseSync(':memory:');
    const v1Exec = createNodeExecutor(v1Db);
    await v1Exec.exec('PRAGMA foreign_keys = ON;');
    await v1Exec.exec(`
      CREATE TABLE categories (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        normalized_name TEXT NOT NULL UNIQUE CHECK (length(trim(normalized_name)) > 0),
        description TEXT,
        parent_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
        is_predefined INTEGER NOT NULL DEFAULT 0 CHECK (is_predefined IN (0, 1)),
        is_fallback INTEGER NOT NULL DEFAULT 0 CHECK (is_fallback IN (0, 1)),
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE types (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        normalized_name TEXT NOT NULL UNIQUE CHECK (length(trim(normalized_name)) > 0),
        is_predefined INTEGER NOT NULL DEFAULT 0 CHECK (is_predefined IN (0, 1)),
        is_fallback INTEGER NOT NULL DEFAULT 0 CHECK (is_fallback IN (0, 1)),
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE items (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        type_id TEXT NOT NULL REFERENCES types(id) ON DELETE RESTRICT,
        category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
        description TEXT,
        url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE keywords (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        normalized_name TEXT NOT NULL UNIQUE CHECK (length(trim(normalized_name)) > 0)
      );
      CREATE TABLE item_keywords (
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        keyword_id TEXT NOT NULL REFERENCES keywords(id) ON DELETE CASCADE,
        PRIMARY KEY (item_id, keyword_id)
      );
      CREATE TABLE preferences (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
      CREATE VIRTUAL TABLE items_fts USING fts5(
        item_id UNINDEXED,
        name,
        description,
        keywords_text,
        tokenize = 'unicode61'
      );
      INSERT INTO categories VALUES ('cat_others', 'Others', 'others', NULL, NULL, 1, 1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      INSERT INTO types VALUES ('type_other', 'Other', 'other', 1, 1, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      INSERT INTO items VALUES ('legacy_1', 'Legacy Item', 'type_other', 'cat_others', 'Preserved description', NULL, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      INSERT INTO items_fts VALUES ('legacy_1', 'Legacy Item', 'Preserved description', '');
      PRAGMA user_version = 1;
    `);

    const migratedVersion = await runMigrations(v1Exec);
    assert.equal(migratedVersion, LATEST_SCHEMA_VERSION);
    const v2Repos = createRepositories(v1Exec, {
      generateId: nextId,
      now: nextTime,
    });

    assert.equal((await v2Repos.items.getById('legacy_1'))?.name, 'Legacy Item');
    const col = await v2Repos.collections.create({ name: 'Migrated List' });
    await v2Repos.collections.addItem(col.id, 'legacy_1');
    assert.equal(await v2Repos.collections.countForItem('legacy_1'), 1);

    await v2Repos.items.delete('legacy_1');
    assert.equal((await v2Repos.collections.listItemIds(col.id)).length, 0);
    assert.equal((await v2Repos.collections.getById(col.id))?.name, 'Migrated List');
  });

  it('enforces collection CRUD, uniqueness, timestamp semantics, and membership rules', async () => {
    const colB = await repos.collections.create({
      name: '  Weekend Watchlist  ',
      description: '  Movies and anime  ',
    });
    const colA = await repos.collections.create({
      name: 'alpha reading',
    });
    assert.equal(colB.createdAt, colB.updatedAt);
    assert.equal(colB.description, 'Movies and anime');

    // Alphabetical ordering by normalized_name ASC, id ASC
    assert.deepEqual(
      (await repos.collections.list()).map((c) => c.id),
      [colA.id, colB.id]
    );

    // Validation & case-insensitive uniqueness
    await assert.rejects(
      () => repos.collections.create({ name: '   ' }),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'VALIDATION'
    );
    await assert.rejects(
      () => repos.collections.create({ name: 'WEEKEND WATCHLIST' }),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'DUPLICATE_NAME'
    );

    const item1 = await repos.items.create({
      name: 'Inception',
      typeId: 'type_movie',
      categoryId: 'cat_entertainment',
    });
    const item2 = await repos.items.create({
      name: 'Clean Code',
      typeId: 'type_article',
      categoryId: 'cat_technology',
    });
    const item3 = await repos.items.create({
      name: 'Uncollected Note',
      typeId: 'type_note',
      categoryId: 'cat_ideas',
    });

    // Item in zero collections still appears globally
    assert.equal((await repos.collections.listForItem(item3.id)).length, 0);
    assert.equal((await repos.items.countAll()), 3);

    // Adding items does NOT touch collections.updated_at
    const add1 = await repos.collections.addItem(colB.id, item1.id);
    assert.equal(add1.added, true);
    const afterAddB = await repos.collections.getById(colB.id);
    assert.equal(afterAddB?.updatedAt, colB.updatedAt);
    assert.equal(afterAddB?.itemCount, 1);

    const firstMembership = (await repos.collections.listForItem(item1.id))[0];
    assert.ok(firstMembership);

    // Duplicate add is a no-op and preserves existing added_at
    const dupAdd = await repos.collections.addItem(colB.id, item1.id);
    assert.equal(dupAdd.added, false);
    assert.equal(dupAdd.membershipId, null);
    const membershipAfterDup = (await repos.collections.listForItem(item1.id))[0];
    assert.equal(membershipAfterDup.addedAt, firstMembership.addedAt);

    // Same item in a second collection gets its own independent added_at
    await repos.collections.addItem(colA.id, item1.id);
    const item1Memberships = await repos.collections.listForItem(item1.id);
    assert.equal(item1Memberships.length, 2);
    const membershipInA = item1Memberships.find((m) => m.id === colA.id);
    const membershipInB = item1Memberships.find((m) => m.id === colB.id);
    assert.ok(membershipInA && membershipInB);
    assert.notEqual(membershipInA.addedAt, membershipInB.addedAt);

    // FK violations throw instead of being swallowed
    await assert.rejects(
      () => repos.collections.addItem('missing_col', item1.id),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'VALIDATION'
    );
    await assert.rejects(
      () => repos.collections.addItem(colA.id, 'missing_item'),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'VALIDATION'
    );

    // Bulk addItems skips duplicates and does not change updated_at
    const bulkResult = await repos.collections.addItems(colB.id, [
      item1.id,
      item2.id,
      item2.id,
    ]);
    assert.equal(bulkResult.addedCount, 1);
    assert.equal((await repos.collections.getById(colB.id))?.updatedAt, colB.updatedAt);
    assert.equal((await repos.collections.getById(colB.id))?.itemCount, 2);

    // Updating metadata updates updated_at while preserving created_at & memberships
    const updatedB = await repos.collections.update(colB.id, {
      name: 'Watchlist & Reads',
      description: 'Updated description',
    });
    assert.equal(updatedB.createdAt, colB.createdAt);
    assert.notEqual(updatedB.updatedAt, colB.updatedAt);
    assert.equal((await repos.collections.getById(colB.id))?.itemCount, 2);

    // Removing item keeps original item and its membership in other collections
    assert.equal(await repos.collections.removeItem(colB.id, item1.id), true);
    assert.equal(await repos.collections.removeItem(colB.id, item1.id), false);
    assert.ok((await repos.items.getById(item1.id)) !== null);
    assert.equal(await repos.collections.countForItem(item1.id), 1);
    assert.equal((await repos.collections.getById(colB.id))?.updatedAt, updatedB.updatedAt);

    // setItemCollections preserves added_at on unchanged memberships and leaves updated_at intact
    await repos.collections.setItemCollections(item1.id, [colA.id, colB.id]);
    const synced = await repos.collections.listForItem(item1.id);
    assert.equal(synced.length, 2);
    assert.equal(synced.find((m) => m.id === colA.id)?.addedAt, membershipInA.addedAt);
    assert.equal((await repos.collections.getById(colA.id))?.updatedAt, colA.updatedAt);
    assert.equal((await repos.collections.getById(colB.id))?.updatedAt, updatedB.updatedAt);

    // Deleting a collection removes memberships only; items & FTS stay intact
    const delResult = await repos.collections.delete(colB.id);
    assert.equal(delResult.deletedId, colB.id);
    assert.equal(delResult.removedMembershipCount, 2);
    assert.ok((await repos.items.getById(item1.id)) !== null);
    assert.ok((await repos.items.getById(item2.id)) !== null);
    assert.equal((await repos.items.query({ search: 'inception' })).length, 1);
    assert.equal(await repos.collections.countForItem(item1.id), 1);

    // Deleting an item cascades removal of its remaining memberships
    assert.equal(await repos.items.delete(item1.id), true);
    assert.equal((await repos.collections.getById(colA.id))?.itemCount, 0);
  });

  it('supports searching and filtering items strictly within a collection', async () => {
    const col = await repos.collections.create({ name: 'Career Path' });
    const py = await repos.items.create({
      name: 'Python Systems',
      typeId: 'type_article',
      categoryId: 'cat_technology',
      description: 'Asyncio and C++ bindings',
      keywords: ['python', 'backend'],
    });
    const vid = await repos.items.create({
      name: 'Python Lecture',
      typeId: 'type_video',
      categoryId: 'cat_education_learning',
      keywords: ['python'],
    });
    const outside = await repos.items.create({
      name: 'Python Outside',
      typeId: 'type_article',
      categoryId: 'cat_technology',
      keywords: ['python'],
    });

    await repos.collections.addItems(col.id, [py.id, vid.id]);
    assert.ok(outside.id);

    // Search is scoped to the collection only
    assert.deepEqual(
      (await repos.items.query({ collectionId: col.id, search: 'python' }))
        .map((i) => i.name)
        .sort(),
      ['Python Lecture', 'Python Systems']
    );

    // Symbol post-filter works inside a collection
    assert.deepEqual(
      (await repos.items.query({ collectionId: col.id, search: 'c++' })).map(
        (i) => i.name
      ),
      ['Python Systems']
    );

    // Category filter narrows strictly within the collection (never includes outside items)
    assert.deepEqual(
      (
        await repos.items.query({
          collectionId: col.id,
          sidebarCategoryId: 'cat_ideas', // ignored when collectionId is set
          filters: {
            ...createEmptyFilters(),
            categoryIds: ['cat_technology'],
          },
        })
      ).map((i) => i.name),
      ['Python Systems']
    );

    // Type + alphabetical sort
    const byType = await repos.items.query({
      collectionId: col.id,
      filters: {
        ...createEmptyFilters(),
        typeIds: ['type_video', 'type_article'],
        sort: 'alphabetical',
      },
    });
    assert.deepEqual(
      byType.map((i) => i.name),
      ['Python Lecture', 'Python Systems']
    );
  });

  it('handles edge cases: many items, many collections, and long strings', async () => {
    const longName = 'A'.repeat(180);
    const longDescription = 'Desc '.repeat(120).trim();
    const bigCol = await repos.collections.create({
      name: longName,
      description: longDescription,
    });
    assert.equal(bigCol.name, longName);
    assert.equal(bigCol.description, longDescription);

    const itemIds: string[] = [];
    for (let i = 0; i < 30; i++) {
      const created = await repos.items.create({
        name: `Bulk Item ${i}`,
        typeId: OTHER_TYPE_ID,
        categoryId: OTHERS_CATEGORY_ID,
      });
      itemIds.push(created.id);
    }

    const bulkAdd = await repos.collections.addItems(bigCol.id, itemIds);
    assert.equal(bulkAdd.addedCount, 30);
    assert.equal((await repos.collections.getById(bigCol.id))?.itemCount, 30);

    // Item belonging to many collections
    const collections = [];
    for (let i = 0; i < 12; i++) {
      collections.push(
        await repos.collections.create({ name: `Collection ${i}` })
      );
    }
    await repos.collections.setItemCollections(
      itemIds[0],
      [bigCol.id, ...collections.map((c) => c.id)]
    );
    assert.equal(await repos.collections.countForItem(itemIds[0]), 13);

    // Deleting a collection with many items removes memberships only
    const delBig = await repos.collections.delete(bigCol.id);
    assert.equal(delBig.removedMembershipCount, 30);
    assert.equal(await repos.items.countAll(), 30);
    assert.equal(await repos.collections.countForItem(itemIds[0]), 12);
  });

  it('stores, orders, deletes, and cascades item images', async () => {
    const itemA = await repos.items.create({
      name: 'Reference Sketches',
      typeId: OTHER_TYPE_ID,
      categoryId: OTHERS_CATEGORY_ID,
    });
    const itemB = await repos.items.create({
      name: 'Architecture Notes',
      typeId: OTHER_TYPE_ID,
      categoryId: OTHERS_CATEGORY_ID,
    });

    assert.deepEqual(await repos.itemImages.listForItem(itemA.id), []);

    // First batch starts at sortOrder 0
    const batch1 = await repos.itemImages.addMany(itemA.id, [
      {
        filePath: `item-images/${itemA.id}/one.jpg`,
        mimeType: 'image/jpeg',
        width: 1200,
        height: 900,
      },
      {
        filePath: `item-images/${itemA.id}/two.png`,
        mimeType: 'image/png',
        width: 800,
        height: 600,
      },
    ]);
    assert.equal(batch1.length, 2);
    assert.deepEqual(
      batch1.map((img) => img.sortOrder),
      [0, 1]
    );

    // Second batch appends after existing max sortOrder
    const batch2 = await repos.itemImages.addMany(itemA.id, [
      {
        filePath: `item-images/${itemA.id}/three.webp`,
        mimeType: 'image/webp',
      },
    ]);
    assert.equal(batch2[0].sortOrder, 2);
    assert.equal(batch2[0].width, null);
    assert.equal(batch2[0].height, null);

    // Item scoping
    await repos.itemImages.addMany(itemB.id, [
      { filePath: `item-images/${itemB.id}/only.jpg` },
    ]);
    assert.equal((await repos.itemImages.listForItem(itemA.id)).length, 3);
    assert.equal((await repos.itemImages.listForItem(itemB.id)).length, 1);

    // Rejects empty path and unknown itemId
    await assert.rejects(
      () => repos.itemImages.addMany(itemA.id, [{ filePath: '   ' }]),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'VALIDATION'
    );
    await assert.rejects(
      () =>
        repos.itemImages.addMany('missing_item', [
          { filePath: 'item-images/missing/a.jpg' },
        ]),
      (err: unknown) =>
        err instanceof RepositoryError && err.code === 'VALIDATION'
    );

    // Deleting a single image returns it and leaves siblings intact
    const removed = await repos.itemImages.delete(batch1[0].id);
    assert.equal(removed?.id, batch1[0].id);
    assert.equal(removed?.filePath, `item-images/${itemA.id}/one.jpg`);
    assert.equal(await repos.itemImages.delete(batch1[0].id), null);
    assert.deepEqual(
      (await repos.itemImages.listForItem(itemA.id)).map((img) => img.id),
      [batch1[1].id, batch2[0].id]
    );

    // Deleting the parent item cascades image rows
    const itemDeleted = await repos.items.delete(itemA.id);
    assert.equal(itemDeleted, true);
    assert.deepEqual(await repos.itemImages.listForItem(itemA.id), []);
    assert.equal((await repos.itemImages.listForItem(itemB.id)).length, 1);
  });
});
