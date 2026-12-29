import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, it } from 'node:test';

import type { DatabaseExecutor, SqlBindParams, SqlBindValue } from '@/data/database/executor';
import { runMigrations } from '@/data/database/migrations';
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

    await repos.items.create({
      name: 'Saved Item',
      typeId: 'type_idea',
      categoryId: 'cat_ideas',
      keywords: ['backup'],
    });

    const payload = await repos.exportData.buildBackupPayload();
    assert.equal(payload.schemaVersion, 1);
    assert.ok(payload.exportedAt.endsWith('Z'));
    assert.equal(payload.categories.length, 6);
    assert.equal(payload.types.length, 11);
    assert.equal(payload.items.length, 1);
    assert.deepEqual(payload.items[0].keywords, ['backup']);
    assert.equal(payload.preferences.view_mode, 'list');
  });
});
