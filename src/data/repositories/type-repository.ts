import type { DatabaseExecutor } from '@/data/database/executor';
import { OTHER_TYPE_ID, type ItemType } from '@/domain/models';
import { RepositoryError, validateTypeName } from '@/domain/validation';
import { nowIsoString } from '@/utils/date';
import { createId } from '@/utils/id';
import type {
  RepositoryDependencies,
  TypeRepository,
  TypeWithCount,
} from './types';

type TypeRow = {
  id: string;
  name: string;
  normalized_name: string;
  is_predefined: number;
  is_fallback: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

type TypeWithCountRow = TypeRow & {
  item_count: number;
};

function mapTypeRow(row: TypeRow): ItemType {
  return {
    id: row.id,
    name: row.name,
    normalizedName: row.normalized_name,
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

export function createTypeRepository(
  executor: DatabaseExecutor,
  deps: RepositoryDependencies = {}
): TypeRepository {
  const generateId = deps.generateId ?? createId;
  const now = deps.now ?? nowIsoString;

  return {
    async list() {
      const rows = await executor.getAll<TypeRow>(
        `SELECT * FROM types
         ORDER BY is_fallback ASC, sort_order ASC, name COLLATE NOCASE ASC, id ASC;`
      );
      return rows.map(mapTypeRow);
    },

    async listWithCounts(): Promise<TypeWithCount[]> {
      const rows = await executor.getAll<TypeWithCountRow>(
        `SELECT
           t.*,
           COUNT(i.id) AS item_count
         FROM types t
         LEFT JOIN items i ON i.type_id = t.id
         GROUP BY t.id
         ORDER BY t.is_fallback ASC, t.sort_order ASC, t.name COLLATE NOCASE ASC, t.id ASC;`
      );
      return rows.map((row) => ({
        ...mapTypeRow(row),
        itemCount: row.item_count,
      }));
    },

    async getById(id) {
      const row = await executor.getFirst<TypeRow>(
        'SELECT * FROM types WHERE id = ?;',
        [id]
      );
      return row ? mapTypeRow(row) : null;
    },

    async countItems(id) {
      const row = await executor.getFirst<{ count: number }>(
        'SELECT COUNT(*) AS count FROM items WHERE type_id = ?;',
        [id]
      );
      return row?.count ?? 0;
    },

    async create(input) {
      const validation = validateTypeName(input.name);
      if (!validation.valid) {
        throw new RepositoryError('VALIDATION', validation.error);
      }

      const existing = await executor.getFirst<{ id: string }>(
        'SELECT id FROM types WHERE normalized_name = ?;',
        [validation.normalizedName]
      );
      if (existing) {
        throw new RepositoryError(
          'DUPLICATE_NAME',
          `A type named "${validation.name}" already exists.`
        );
      }

      const maxOrderRow = await executor.getFirst<{ max_order: number | null }>(
        'SELECT MAX(sort_order) AS max_order FROM types;'
      );
      const sortOrder = (maxOrderRow?.max_order ?? 0) + 1;
      const id = generateId();
      const timestamp = now();

      try {
        await executor.run(
          `INSERT INTO types (
             id,
             name,
             normalized_name,
             is_predefined,
             is_fallback,
             sort_order,
             created_at,
             updated_at
           ) VALUES (?, ?, ?, 0, 0, ?, ?, ?);`,
          [
            id,
            validation.name,
            validation.normalizedName,
            sortOrder,
            timestamp,
            timestamp,
          ]
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new RepositoryError(
            'DUPLICATE_NAME',
            `A type named "${validation.name}" already exists.`
          );
        }
        throw error;
      }

      return {
        id,
        name: validation.name,
        normalizedName: validation.normalizedName,
        isPredefined: false,
        isFallback: false,
        sortOrder,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    },

    async rename(id, rawName) {
      const existing = await executor.getFirst<TypeRow>(
        'SELECT * FROM types WHERE id = ?;',
        [id]
      );
      if (!existing) {
        throw new RepositoryError('NOT_FOUND', 'Type not found.');
      }

      if (existing.is_fallback === 1 || existing.id === OTHER_TYPE_ID) {
        throw new RepositoryError(
          'PROTECTED_FALLBACK',
          'The default "Other" type cannot be renamed.'
        );
      }

      const validation = validateTypeName(rawName);
      if (!validation.valid) {
        throw new RepositoryError('VALIDATION', validation.error);
      }

      const duplicate = await executor.getFirst<{ id: string }>(
        'SELECT id FROM types WHERE normalized_name = ? AND id != ?;',
        [validation.normalizedName, id]
      );
      if (duplicate) {
        throw new RepositoryError(
          'DUPLICATE_NAME',
          `A type named "${validation.name}" already exists.`
        );
      }

      const updatedAt = now();

      try {
        await executor.run(
          `UPDATE types
           SET name = ?, normalized_name = ?, updated_at = ?
           WHERE id = ?;`,
          [validation.name, validation.normalizedName, updatedAt, id]
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new RepositoryError(
            'DUPLICATE_NAME',
            `A type named "${validation.name}" already exists.`
          );
        }
        throw error;
      }

      return {
        ...mapTypeRow(existing),
        name: validation.name,
        normalizedName: validation.normalizedName,
        updatedAt,
      };
    },

    async delete(id) {
      return await executor.withTransaction(async (tx) => {
        const existing = await tx.getFirst<TypeRow>(
          'SELECT * FROM types WHERE id = ?;',
          [id]
        );
        if (!existing) {
          throw new RepositoryError('NOT_FOUND', 'Type not found.');
        }

        if (existing.is_fallback === 1 || existing.id === OTHER_TYPE_ID) {
          throw new RepositoryError(
            'PROTECTED_FALLBACK',
            'The default "Other" type cannot be deleted.'
          );
        }

        const fallback = await tx.getFirst<{ id: string }>(
          'SELECT id FROM types WHERE id = ?;',
          [OTHER_TYPE_ID]
        );
        if (!fallback) {
          throw new RepositoryError(
            'DATABASE',
            'Protected fallback type "Other" is missing.'
          );
        }

        const timestamp = now();
        const reassignResult = await tx.run(
          'UPDATE items SET type_id = ?, updated_at = ? WHERE type_id = ?;',
          [OTHER_TYPE_ID, timestamp, id]
        );

        await tx.run('DELETE FROM types WHERE id = ?;', [id]);

        return {
          deletedId: id,
          reassignedItemCount: reassignResult.changes,
          fallbackId: OTHER_TYPE_ID,
        };
      });
    },
  };
}
