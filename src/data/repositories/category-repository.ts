import type { DatabaseExecutor } from '@/data/database/executor';
import { OTHERS_CATEGORY_ID, type Category } from '@/domain/models';
import { RepositoryError, validateCategoryName } from '@/domain/validation';
import { nowIsoString } from '@/utils/date';
import { createId } from '@/utils/id';
import type {
  CategoryRepository,
  CategoryWithCount,
  RepositoryDependencies,
} from './types';

type CategoryRow = {
  id: string;
  name: string;
  normalized_name: string;
  description: string | null;
  parent_id: string | null;
  is_predefined: number;
  is_fallback: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

type CategoryWithCountRow = CategoryRow & {
  item_count: number;
};

function mapCategoryRow(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    normalizedName: row.normalized_name,
    description: row.description,
    parentId: row.parent_id,
    isPredefined: row.is_predefined === 1,
    isFallback: row.is_fallback === 1,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Error && /UNIQUE constraint failed/i.test(error.message)
  );
}

export function createCategoryRepository(
  executor: DatabaseExecutor,
  deps: RepositoryDependencies = {}
): CategoryRepository {
  const generateId = deps.generateId ?? createId;
  const now = deps.now ?? nowIsoString;

  return {
    async list() {
      const rows = await executor.getAll<CategoryRow>(
        `SELECT * FROM categories
         ORDER BY
           CASE WHEN parent_id IS NULL THEN 0 ELSE 1 END ASC,
           is_fallback ASC,
           sort_order ASC,
           name COLLATE NOCASE ASC,
           id ASC;`
      );
      return rows.map(mapCategoryRow);
    },

    async listWithCounts(): Promise<CategoryWithCount[]> {
      const rows = await executor.getAll<CategoryWithCountRow>(
        `SELECT
           c.*,
           COUNT(i.id) AS item_count
         FROM categories c
         LEFT JOIN items i ON i.category_id = c.id
         GROUP BY c.id
         ORDER BY
           CASE WHEN c.parent_id IS NULL THEN 0 ELSE 1 END ASC,
           c.is_fallback ASC,
           c.sort_order ASC,
           c.name COLLATE NOCASE ASC,
           c.id ASC;`
      );
      return rows.map((row) => ({
        ...mapCategoryRow(row),
        itemCount: row.item_count,
      }));
    },

    async getById(id) {
      const row = await executor.getFirst<CategoryRow>(
        'SELECT * FROM categories WHERE id = ?;',
        [id]
      );
      return row ? mapCategoryRow(row) : null;
    },

    async countItems(id) {
      const row = await executor.getFirst<{ count: number }>(
        'SELECT COUNT(*) AS count FROM items WHERE category_id = ?;',
        [id]
      );
      return row?.count ?? 0;
    },

    async create(input) {
      const validation = validateCategoryName(input.name);
      if (!validation.valid) {
        throw new RepositoryError('VALIDATION', validation.error);
      }

      const parentId =
        input.parentId === undefined ? OTHERS_CATEGORY_ID : input.parentId;
      if (parentId !== null && parentId !== OTHERS_CATEGORY_ID) {
        throw new RepositoryError(
          'INVALID_PARENT',
          'Custom categories can only be nested under Others.'
        );
      }

      const existing = await executor.getFirst<{ id: string }>(
        'SELECT id FROM categories WHERE normalized_name = ?;',
        [validation.normalizedName]
      );
      if (existing) {
        throw new RepositoryError(
          'DUPLICATE_NAME',
          `A category named "${validation.name}" already exists.`
        );
      }

      const maxOrderRow = await executor.getFirst<{ max_order: number | null }>(
        'SELECT MAX(sort_order) AS max_order FROM categories;'
      );
      const sortOrder = (maxOrderRow?.max_order ?? 0) + 1;
      const id = generateId();
      const timestamp = now();
      const description = input.description?.trim() || null;

      try {
        await executor.run(
          `INSERT INTO categories (
             id,
             name,
             normalized_name,
             description,
             parent_id,
             is_predefined,
             is_fallback,
             sort_order,
             created_at,
             updated_at
           ) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?);`,
          [
            id,
            validation.name,
            validation.normalizedName,
            description,
            parentId,
            sortOrder,
            timestamp,
            timestamp,
          ]
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new RepositoryError(
            'DUPLICATE_NAME',
            `A category named "${validation.name}" already exists.`
          );
        }
        throw error;
      }

      return {
        id,
        name: validation.name,
        normalizedName: validation.normalizedName,
        description,
        parentId,
        isPredefined: false,
        isFallback: false,
        sortOrder,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    },

    async rename(id, rawName, rawDescription) {
      const existing = await executor.getFirst<CategoryRow>(
        'SELECT * FROM categories WHERE id = ?;',
        [id]
      );
      if (!existing) {
        throw new RepositoryError('NOT_FOUND', 'Category not found.');
      }

      if (existing.is_fallback === 1 || existing.id === OTHERS_CATEGORY_ID) {
        throw new RepositoryError(
          'PROTECTED_FALLBACK',
          'The default "Others" category cannot be renamed.'
        );
      }

      const validation = validateCategoryName(rawName);
      if (!validation.valid) {
        throw new RepositoryError('VALIDATION', validation.error);
      }

      const duplicate = await executor.getFirst<{ id: string }>(
        'SELECT id FROM categories WHERE normalized_name = ? AND id != ?;',
        [validation.normalizedName, id]
      );
      if (duplicate) {
        throw new RepositoryError(
          'DUPLICATE_NAME',
          `A category named "${validation.name}" already exists.`
        );
      }

      const updatedAt = now();
      const description =
        rawDescription === undefined
          ? existing.description
          : rawDescription?.trim() || null;

      try {
        await executor.run(
          `UPDATE categories
           SET name = ?, normalized_name = ?, description = ?, updated_at = ?
           WHERE id = ?;`,
          [
            validation.name,
            validation.normalizedName,
            description,
            updatedAt,
            id,
          ]
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new RepositoryError(
            'DUPLICATE_NAME',
            `A category named "${validation.name}" already exists.`
          );
        }
        throw error;
      }

      return {
        ...mapCategoryRow(existing),
        name: validation.name,
        normalizedName: validation.normalizedName,
        description,
        updatedAt,
      };
    },

    async delete(id) {
      return await executor.withTransaction(async (tx) => {
        const existing = await tx.getFirst<CategoryRow>(
          'SELECT * FROM categories WHERE id = ?;',
          [id]
        );
        if (!existing) {
          throw new RepositoryError('NOT_FOUND', 'Category not found.');
        }

        if (existing.is_fallback === 1 || existing.id === OTHERS_CATEGORY_ID) {
          throw new RepositoryError(
            'PROTECTED_FALLBACK',
            'The default "Others" category cannot be deleted.'
          );
        }

        const fallback = await tx.getFirst<{ id: string }>(
          'SELECT id FROM categories WHERE id = ?;',
          [OTHERS_CATEGORY_ID]
        );
        if (!fallback) {
          throw new RepositoryError(
            'DATABASE',
            'Protected fallback category "Others" is missing.'
          );
        }

        const timestamp = now();
        const reassignResult = await tx.run(
          'UPDATE items SET category_id = ?, updated_at = ? WHERE category_id = ?;',
          [OTHERS_CATEGORY_ID, timestamp, id]
        );

        await tx.run('DELETE FROM categories WHERE id = ?;', [id]);

        return {
          deletedId: id,
          reassignedItemCount: reassignResult.changes,
          fallbackId: OTHERS_CATEGORY_ID,
        };
      });
    },
  };
}
