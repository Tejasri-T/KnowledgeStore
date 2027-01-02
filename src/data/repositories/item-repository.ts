import type {
  DatabaseExecutor,
  SqlBindValue,
} from '@/data/database/executor';
import {
  DEFAULT_ITEM_FILTERS,
  resolveEffectiveCategoryIds,
  validateItemFilters,
  type ItemQueryParams,
  type SortOption,
} from '@/domain/filters';
import { OTHERS_CATEGORY_ID, type ItemWithDetails, type Keyword } from '@/domain/models';
import {
  RepositoryError,
  validateItemInput,
  type NormalizedKeywordInput,
} from '@/domain/validation';
import {
  localDayEndToUtcIso,
  localDayStartToUtcIso,
  nowIsoString,
} from '@/utils/date';
import {
  buildFtsMatchQuery,
  extractSymbolSearchTerms,
  flattenKeywordsForFts,
  hasSearchText,
  matchesSymbolSearchTerms,
} from '@/utils/fts';
import {
  computeEmbeddingContentHash,
  prepareEmbeddingText,
} from '@/utils/hash';
import { createId } from '@/utils/id';
import type { ItemRepository, RepositoryDependencies } from './types';

type ItemJoinedRow = {
  id: string;
  name: string;
  type_id: string;
  category_id: string;
  description: string | null;
  url: string | null;
  created_at: string;
  updated_at: string;
  type_name: string;
  category_name: string;
  category_parent_id: string | null;
};

type ItemKeywordRow = {
  item_id: string;
  keyword_id: string;
  name: string;
  normalized_name: string;
};

type KeywordRow = {
  id: string;
  name: string;
  normalized_name: string;
};

function orderByClause(sort: SortOption): string {
  switch (sort) {
    case 'oldest':
      return 'i.created_at ASC, i.id ASC';
    case 'alphabetical':
      return 'i.name COLLATE NOCASE ASC, i.id ASC';
    case 'newest':
    default:
      return 'i.created_at DESC, i.id ASC';
  }
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function formatFirstValidationError(
  errors: Partial<Record<'name' | 'typeId' | 'categoryId', string>>
): string {
  return (
    errors.name ??
    errors.typeId ??
    errors.categoryId ??
    'Invalid item data.'
  );
}

async function fetchKeywordsByItemIds(
  executor: DatabaseExecutor,
  itemIds: readonly string[]
): Promise<Map<string, Keyword[]>> {
  const result = new Map<string, Keyword[]>();
  if (itemIds.length === 0) {
    return result;
  }

  const rows = await executor.getAll<ItemKeywordRow>(
    `SELECT
       ik.item_id,
       k.id AS keyword_id,
       k.name,
       k.normalized_name
     FROM item_keywords ik
     INNER JOIN keywords k ON k.id = ik.keyword_id
     WHERE ik.item_id IN (${placeholders(itemIds.length)})
     ORDER BY k.name COLLATE NOCASE ASC, k.id ASC;`,
    [...itemIds]
  );

  for (const row of rows) {
    const existing = result.get(row.item_id) ?? [];
    existing.push({
      id: row.keyword_id,
      name: row.name,
      normalizedName: row.normalized_name,
    });
    result.set(row.item_id, existing);
  }

  return result;
}

function mapItemRow(
  row: ItemJoinedRow,
  keywords: Keyword[]
): ItemWithDetails {
  return {
    id: row.id,
    name: row.name,
    typeId: row.type_id,
    categoryId: row.category_id,
    description: row.description,
    url: row.url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    typeName: row.type_name,
    categoryName: row.category_name,
    categoryParentId: row.category_parent_id,
    keywords,
  };
}

async function upsertKeywordsAndLink(
  tx: DatabaseExecutor,
  itemId: string,
  keywords: readonly NormalizedKeywordInput[],
  generateId: () => string
): Promise<string[]> {
  const linkedNames: string[] = [];

  for (const keyword of keywords) {
    let row = await tx.getFirst<{ id: string; name: string }>(
      'SELECT id, name FROM keywords WHERE normalized_name = ?;',
      [keyword.normalizedName]
    );

    if (!row) {
      const keywordId = generateId();
      await tx.run(
        'INSERT INTO keywords (id, name, normalized_name) VALUES (?, ?, ?);',
        [keywordId, keyword.name, keyword.normalizedName]
      );
      row = { id: keywordId, name: keyword.name };
    }

    await tx.run(
      'INSERT OR IGNORE INTO item_keywords (item_id, keyword_id) VALUES (?, ?);',
      [itemId, row.id]
    );
    linkedNames.push(row.name);
  }

  return linkedNames;
}

async function pruneOrphanKeywords(tx: DatabaseExecutor): Promise<void> {
  await tx.run(
    `DELETE FROM keywords
     WHERE NOT EXISTS (
       SELECT 1 FROM item_keywords ik WHERE ik.keyword_id = keywords.id
     );`
  );
}

async function syncItemFts(
  tx: DatabaseExecutor,
  itemId: string,
  name: string,
  description: string | null,
  keywordNames: readonly string[]
): Promise<void> {
  await tx.run('DELETE FROM items_fts WHERE item_id = ?;', [itemId]);
  await tx.run(
    `INSERT INTO items_fts (item_id, name, description, keywords_text)
     VALUES (?, ?, ?, ?);`,
    [itemId, name, description ?? '', flattenKeywordsForFts(keywordNames)]
  );
}

function isForeignKeyConstraintError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /FOREIGN KEY constraint failed/i.test(error.message)
  );
}

async function fetchItemDetailsById(
  executor: DatabaseExecutor,
  id: string
): Promise<ItemWithDetails | null> {
  const row = await executor.getFirst<ItemJoinedRow>(
    `SELECT
       i.*,
       t.name AS type_name,
       c.name AS category_name,
       c.parent_id AS category_parent_id
     FROM items i
     INNER JOIN types t ON t.id = i.type_id
     INNER JOIN categories c ON c.id = i.category_id
     WHERE i.id = ?;`,
    [id]
  );

  if (!row) {
    return null;
  }

  const keywordMap = await fetchKeywordsByItemIds(executor, [id]);
  return mapItemRow(row, keywordMap.get(id) ?? []);
}

async function invalidateItemEmbeddingIfChanged(
  tx: DatabaseExecutor,
  itemId: string,
  name: string,
  description: string | null,
  keywordNames: readonly string[],
  updatedAt: string
): Promise<void> {
  const existing = await tx.getFirst<{
    model_key: string;
    content_hash: string;
    status: string;
  }>(
    'SELECT model_key, content_hash, status FROM item_embeddings WHERE item_id = ?;',
    [itemId]
  );

  if (!existing) {
    return;
  }

  const text = prepareEmbeddingText({
    name,
    description,
    keywords: keywordNames,
  });
  const nextHash = computeEmbeddingContentHash(existing.model_key, text);

  if (existing.content_hash === nextHash) {
    return;
  }

  // Content changed: clear vector atomically so stale embeddings never match.
  await tx.run(
    `UPDATE item_embeddings
     SET content_hash = ?,
         vector = NULL,
         status = 'pending',
         retry_count = 0,
         last_error = NULL,
         next_retry_at = NULL,
         updated_at = ?
     WHERE item_id = ?;`,
    [nextHash, updatedAt, itemId]
  );
}

/**
 * Builds structured SQL filter joins/predicates WITHOUT any FTS5 MATCH clause.
 * Shared by Normal search and Vector Search candidate pre-filtering.
 */
function buildStructuredFilterSql(params: Omit<ItemQueryParams, 'search'>): {
  joinClauses: string[];
  whereClauses: string[];
  bindParams: SqlBindValue[];
  sort: SortOption;
} {
  const filters = params.filters ?? DEFAULT_ITEM_FILTERS;
  const whereClauses: string[] = [];
  const bindParams: SqlBindValue[] = [];
  const joinClauses: string[] = [];

  const scopedCollectionId = params.collectionId?.trim() ?? '';
  const isCollectionScoped = scopedCollectionId.length > 0;

  if (isCollectionScoped) {
    joinClauses.push(
      'INNER JOIN collection_items ci ON ci.item_id = i.id'
    );
    whereClauses.push('ci.collection_id = ?');
    bindParams.push(scopedCollectionId);
  }

  const effectiveCategoryIds = isCollectionScoped
    ? filters.categoryIds.length > 0
      ? [...new Set(filters.categoryIds)]
      : null
    : resolveEffectiveCategoryIds(
        params.sidebarCategoryId,
        filters.categoryIds
      );
  if (effectiveCategoryIds !== null) {
    const shouldIncludeOthersSubcategories =
      !isCollectionScoped &&
      params.includeSubcategories === true &&
      filters.categoryIds.length === 0 &&
      params.sidebarCategoryId === OTHERS_CATEGORY_ID;

    if (shouldIncludeOthersSubcategories) {
      whereClauses.push('(i.category_id = ? OR c.parent_id = ?)');
      bindParams.push(OTHERS_CATEGORY_ID, OTHERS_CATEGORY_ID);
    } else {
      whereClauses.push(
        `i.category_id IN (${placeholders(effectiveCategoryIds.length)})`
      );
      bindParams.push(...effectiveCategoryIds);
    }
  }

  if (filters.typeIds.length > 0) {
    const uniqueTypeIds = [...new Set(filters.typeIds)];
    whereClauses.push(`i.type_id IN (${placeholders(uniqueTypeIds.length)})`);
    bindParams.push(...uniqueTypeIds);
  }

  if (filters.keywordIds.length > 0) {
    const uniqueKeywordIds = [...new Set(filters.keywordIds)];
    whereClauses.push(
      `EXISTS (
         SELECT 1
         FROM item_keywords ik
         WHERE ik.item_id = i.id
           AND ik.keyword_id IN (${placeholders(uniqueKeywordIds.length)})
       )`
    );
    bindParams.push(...uniqueKeywordIds);
  }

  if (filters.dateFrom !== null) {
    whereClauses.push('i.created_at >= ?');
    bindParams.push(localDayStartToUtcIso(filters.dateFrom));
  }

  if (filters.dateTo !== null) {
    whereClauses.push('i.created_at <= ?');
    bindParams.push(localDayEndToUtcIso(filters.dateTo));
  }

  return { joinClauses, whereClauses, bindParams, sort: filters.sort };
}

export function createItemRepository(
  executor: DatabaseExecutor,
  deps: RepositoryDependencies = {}
): ItemRepository {
  const generateId = deps.generateId ?? createId;
  const now = deps.now ?? nowIsoString;

  return {
    async getById(id) {
      return await fetchItemDetailsById(executor, id);
    },

    async getByIds(ids) {
      if (ids.length === 0) {
        return [];
      }

      const uniqueIds = [...new Set(ids)];
      const rows: ItemJoinedRow[] = [];
      const chunkSize = 400;

      for (let start = 0; start < uniqueIds.length; start += chunkSize) {
        const slice = uniqueIds.slice(start, start + chunkSize);
        const batch = await executor.getAll<ItemJoinedRow>(
          `SELECT
             i.id,
             i.name,
             i.type_id,
             i.category_id,
             i.description,
             i.url,
             i.created_at,
             i.updated_at,
             t.name AS type_name,
             c.name AS category_name,
             c.parent_id AS category_parent_id
           FROM items i
           INNER JOIN types t ON t.id = i.type_id
           INNER JOIN categories c ON c.id = i.category_id
           WHERE i.id IN (${placeholders(slice.length)});`,
          slice
        );
        rows.push(...batch);
      }

      const keywordMap = await fetchKeywordsByItemIds(
        executor,
        rows.map((row) => row.id)
      );

      const byId = new Map<string, ItemWithDetails>();
      for (const row of rows) {
        byId.set(row.id, mapItemRow(row, keywordMap.get(row.id) ?? []));
      }

      const ordered: ItemWithDetails[] = [];
      for (const id of ids) {
        const item = byId.get(id);
        if (item) {
          ordered.push(item);
        }
      }
      return ordered;
    },

    async create(input) {
      const validation = validateItemInput(input);
      if (!validation.valid) {
        throw new RepositoryError(
          'VALIDATION',
          formatFirstValidationError(validation.errors)
        );
      }

      const data = validation.data;
      const itemId = generateId();
      const timestamp = now();

      try {
        await executor.withTransaction(async (tx) => {
          await tx.run(
            `INSERT INTO items (
               id,
               name,
               type_id,
               category_id,
               description,
               url,
               created_at,
               updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
            [
              itemId,
              data.name,
              data.typeId,
              data.categoryId,
              data.description,
              data.url,
              timestamp,
              timestamp,
            ]
          );

          const keywordNames = await upsertKeywordsAndLink(
            tx,
            itemId,
            data.keywords,
            generateId
          );

          await syncItemFts(tx, itemId, data.name, data.description, keywordNames);
        });
      } catch (error) {
        if (isForeignKeyConstraintError(error)) {
          throw new RepositoryError(
            'VALIDATION',
            'Selected category or type does not exist.'
          );
        }
        throw error;
      }

      const created = await fetchItemDetailsById(executor, itemId);
      if (!created) {
        throw new RepositoryError('DATABASE', 'Item could not be loaded after save.');
      }

      return created;
    },

    async update(id, input) {
      const validation = validateItemInput(input);
      if (!validation.valid) {
        throw new RepositoryError(
          'VALIDATION',
          formatFirstValidationError(validation.errors)
        );
      }

      const data = validation.data;
      const updatedAt = now();

      try {
        await executor.withTransaction(async (tx) => {
          const existing = await tx.getFirst<{ id: string }>(
            'SELECT id FROM items WHERE id = ?;',
            [id]
          );
          if (!existing) {
            throw new RepositoryError('NOT_FOUND', 'Item not found.');
          }

          await tx.run(
            `UPDATE items
             SET name = ?,
                 type_id = ?,
                 category_id = ?,
                 description = ?,
                 url = ?,
                 updated_at = ?
             WHERE id = ?;`,
            [
              data.name,
              data.typeId,
              data.categoryId,
              data.description,
              data.url,
              updatedAt,
              id,
            ]
          );

          await tx.run('DELETE FROM item_keywords WHERE item_id = ?;', [id]);
          const keywordNames = await upsertKeywordsAndLink(
            tx,
            id,
            data.keywords,
            generateId
          );
          await pruneOrphanKeywords(tx);
          await syncItemFts(tx, id, data.name, data.description, keywordNames);
          await invalidateItemEmbeddingIfChanged(
            tx,
            id,
            data.name,
            data.description,
            keywordNames,
            updatedAt
          );
        });
      } catch (error) {
        if (error instanceof RepositoryError) {
          throw error;
        }
        if (isForeignKeyConstraintError(error)) {
          throw new RepositoryError(
            'VALIDATION',
            'Selected category or type does not exist.'
          );
        }
        throw error;
      }

      const updated = await fetchItemDetailsById(executor, id);
      if (!updated) {
        throw new RepositoryError('NOT_FOUND', 'Item not found after update.');
      }

      return updated;
    },

    async delete(id) {
      return await executor.withTransaction(async (tx) => {
        await tx.run('DELETE FROM items_fts WHERE item_id = ?;', [id]);
        const result = await tx.run('DELETE FROM items WHERE id = ?;', [id]);
        if (result.changes > 0) {
          await pruneOrphanKeywords(tx);
          return true;
        }
        return false;
      });
    },

    async query(params: ItemQueryParams = {}) {
      const filters = params.filters ?? DEFAULT_ITEM_FILTERS;
      const rangeValidation = validateItemFilters(filters);
      if (!rangeValidation.valid) {
        throw new RepositoryError('VALIDATION', rangeValidation.error);
      }

      const rawSearch = params.search ?? '';
      let ftsQuery: string | null = null;
      let symbolTerms: string[] = [];
      if (hasSearchText(rawSearch)) {
        ftsQuery = buildFtsMatchQuery(rawSearch);
        // Punctuation-only query has no indexable FTS tokens -> empty result without error.
        if (ftsQuery === null) {
          return [];
        }
        symbolTerms = extractSymbolSearchTerms(rawSearch);
      }

      const structured = buildStructuredFilterSql(params);
      const { joinClauses, whereClauses, bindParams } = structured;

      if (ftsQuery !== null) {
        joinClauses.push(
          'INNER JOIN items_fts ON items_fts.item_id = i.id'
        );
        whereClauses.push('items_fts MATCH ?');
        bindParams.push(ftsQuery);
      }

      const joinsSql = joinClauses.join('\n         ');
      const whereSql =
        whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

      const rows = await executor.getAll<ItemJoinedRow>(
        `SELECT
           i.id,
           i.name,
           i.type_id,
           i.category_id,
           i.description,
           i.url,
           i.created_at,
           i.updated_at,
           t.name AS type_name,
           c.name AS category_name,
           c.parent_id AS category_parent_id
         FROM items i
         INNER JOIN types t ON t.id = i.type_id
         INNER JOIN categories c ON c.id = i.category_id
         ${joinsSql}
         ${whereSql}
         ORDER BY ${orderByClause(structured.sort)};`,
        bindParams
      );

      const keywordMap = await fetchKeywordsByItemIds(
        executor,
        rows.map((row) => row.id)
      );

      const items = rows.map((row) =>
        mapItemRow(row, keywordMap.get(row.id) ?? [])
      );

      if (symbolTerms.length === 0) {
        return items;
      }

      return items.filter((item) =>
        matchesSymbolSearchTerms(symbolTerms, [
          item.name,
          item.description ?? '',
          ...item.keywords.map((keyword) => keyword.name),
        ])
      );
    },

    async queryCandidateIds(params: Omit<ItemQueryParams, 'search'> = {}) {
      const filters = params.filters ?? DEFAULT_ITEM_FILTERS;
      const rangeValidation = validateItemFilters(filters);
      if (!rangeValidation.valid) {
        throw new RepositoryError('VALIDATION', rangeValidation.error);
      }

      const { joinClauses, whereClauses, bindParams } =
        buildStructuredFilterSql(params);

      const joinsSql = joinClauses.join('\n         ');
      const whereSql =
        whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

      const rows = await executor.getAll<{ id: string }>(
        `SELECT i.id
         FROM items i
         INNER JOIN categories c ON c.id = i.category_id
         ${joinsSql}
         ${whereSql};`,
        bindParams
      );

      return rows.map((row) => row.id);
    },

    async listKeywords() {
      const rows = await executor.getAll<KeywordRow>(
        'SELECT * FROM keywords ORDER BY name COLLATE NOCASE ASC, id ASC;'
      );
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        normalizedName: row.normalized_name,
      }));
    },

    async countAll() {
      const row = await executor.getFirst<{ count: number }>(
        'SELECT COUNT(*) AS count FROM items;'
      );
      return row?.count ?? 0;
    },
  };
}
