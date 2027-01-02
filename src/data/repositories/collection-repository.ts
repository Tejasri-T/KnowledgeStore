import type { DatabaseExecutor } from '@/data/database/executor';
import type { Collection, CollectionItem } from '@/domain/models';
import { RepositoryError, validateCollectionName } from '@/domain/validation';
import { nowIsoString } from '@/utils/date';
import { createId } from '@/utils/id';
import type {
  CollectionMembership,
  CollectionRepository,
  CollectionWithCount,
  RepositoryDependencies,
} from './types';

type CollectionRow = {
  id: string;
  name: string;
  normalized_name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
};

type CollectionWithCountRow = CollectionRow & {
  item_count: number;
};

type CollectionMembershipRow = CollectionRow & {
  membership_id: string;
  added_at: string;
};

type CollectionItemRow = {
  id: string;
  collection_id: string;
  item_id: string;
  added_at: string;
};

function mapCollectionRow(row: CollectionRow): Collection {
  return {
    id: row.id,
    name: row.name,
    normalizedName: row.normalized_name,
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Error && /UNIQUE constraint failed/i.test(error.message)
  );
}

function isForeignKeyConstraintError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /FOREIGN KEY constraint failed/i.test(error.message)
  );
}

function normalizeDescription(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

export function createCollectionRepository(
  executor: DatabaseExecutor,
  deps: RepositoryDependencies = {}
): CollectionRepository {
  const generateId = deps.generateId ?? createId;
  const now = deps.now ?? nowIsoString;

  return {
    async list() {
      const rows = await executor.getAll<CollectionRow>(
        `SELECT * FROM collections
         ORDER BY normalized_name ASC, id ASC;`
      );
      return rows.map(mapCollectionRow);
    },

    async listWithCounts(): Promise<CollectionWithCount[]> {
      const rows = await executor.getAll<CollectionWithCountRow>(
        `SELECT
           col.*,
           COUNT(ci.item_id) AS item_count
         FROM collections col
         LEFT JOIN collection_items ci ON ci.collection_id = col.id
         GROUP BY col.id
         ORDER BY col.normalized_name ASC, col.id ASC;`
      );
      return rows.map((row) => ({
        ...mapCollectionRow(row),
        itemCount: row.item_count,
      }));
    },

    async getById(id): Promise<CollectionWithCount | null> {
      const row = await executor.getFirst<CollectionWithCountRow>(
        `SELECT
           col.*,
           COUNT(ci.item_id) AS item_count
         FROM collections col
         LEFT JOIN collection_items ci ON ci.collection_id = col.id
         WHERE col.id = ?
         GROUP BY col.id;`,
        [id]
      );
      if (!row) {
        return null;
      }
      return {
        ...mapCollectionRow(row),
        itemCount: row.item_count,
      };
    },

    async create(input) {
      const validation = validateCollectionName(input.name);
      if (!validation.valid) {
        throw new RepositoryError('VALIDATION', validation.error);
      }

      const existing = await executor.getFirst<{ id: string }>(
        'SELECT id FROM collections WHERE normalized_name = ?;',
        [validation.normalizedName]
      );
      if (existing) {
        throw new RepositoryError(
          'DUPLICATE_NAME',
          `A collection named "${validation.name}" already exists.`
        );
      }

      const id = generateId();
      const timestamp = now();
      const description = normalizeDescription(input.description);

      try {
        await executor.run(
          `INSERT INTO collections (
             id,
             name,
             normalized_name,
             description,
             created_at,
             updated_at
           ) VALUES (?, ?, ?, ?, ?, ?);`,
          [
            id,
            validation.name,
            validation.normalizedName,
            description,
            timestamp,
            timestamp,
          ]
        );
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new RepositoryError(
            'DUPLICATE_NAME',
            `A collection named "${validation.name}" already exists.`
          );
        }
        throw error;
      }

      return {
        id,
        name: validation.name,
        normalizedName: validation.normalizedName,
        description,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    },

    async update(id, input) {
      const existing = await executor.getFirst<CollectionRow>(
        'SELECT * FROM collections WHERE id = ?;',
        [id]
      );
      if (!existing) {
        throw new RepositoryError('NOT_FOUND', 'Collection not found.');
      }

      const validation = validateCollectionName(input.name);
      if (!validation.valid) {
        throw new RepositoryError('VALIDATION', validation.error);
      }

      const duplicate = await executor.getFirst<{ id: string }>(
        'SELECT id FROM collections WHERE normalized_name = ? AND id != ?;',
        [validation.normalizedName, id]
      );
      if (duplicate) {
        throw new RepositoryError(
          'DUPLICATE_NAME',
          `A collection named "${validation.name}" already exists.`
        );
      }

      const description =
        input.description === undefined
          ? existing.description
          : normalizeDescription(input.description);
      const updatedAt = now();

      try {
        await executor.run(
          `UPDATE collections
           SET name = ?,
               normalized_name = ?,
               description = ?,
               updated_at = ?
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
            `A collection named "${validation.name}" already exists.`
          );
        }
        throw error;
      }

      return {
        ...mapCollectionRow(existing),
        name: validation.name,
        normalizedName: validation.normalizedName,
        description,
        updatedAt,
      };
    },

    async delete(id) {
      return await executor.withTransaction(async (tx) => {
        const existing = await tx.getFirst<{ id: string }>(
          'SELECT id FROM collections WHERE id = ?;',
          [id]
        );
        if (!existing) {
          throw new RepositoryError('NOT_FOUND', 'Collection not found.');
        }

        const countRow = await tx.getFirst<{ count: number }>(
          'SELECT COUNT(*) AS count FROM collection_items WHERE collection_id = ?;',
          [id]
        );
        const removedMembershipCount = countRow?.count ?? 0;

        await tx.run('DELETE FROM collections WHERE id = ?;', [id]);

        return {
          deletedId: id,
          removedMembershipCount,
        };
      });
    },

    async listForItem(itemId): Promise<CollectionMembership[]> {
      const rows = await executor.getAll<CollectionMembershipRow>(
        `SELECT
           col.*,
           ci.id AS membership_id,
           ci.added_at AS added_at
         FROM collection_items ci
         INNER JOIN collections col ON col.id = ci.collection_id
         WHERE ci.item_id = ?
         ORDER BY col.normalized_name ASC, col.id ASC;`,
        [itemId]
      );
      return rows.map((row) => ({
        ...mapCollectionRow(row),
        membershipId: row.membership_id,
        addedAt: row.added_at,
      }));
    },

    async countForItem(itemId) {
      const row = await executor.getFirst<{ count: number }>(
        'SELECT COUNT(*) AS count FROM collection_items WHERE item_id = ?;',
        [itemId]
      );
      return row?.count ?? 0;
    },

    async listItemIds(collectionId) {
      const rows = await executor.getAll<{ item_id: string }>(
        `SELECT item_id
         FROM collection_items
         WHERE collection_id = ?
         ORDER BY item_id ASC;`,
        [collectionId]
      );
      return rows.map((row) => row.item_id);
    },

    async listAllMemberships(): Promise<CollectionItem[]> {
      const rows = await executor.getAll<CollectionItemRow>(
        `SELECT id, collection_id, item_id, added_at
         FROM collection_items
         ORDER BY collection_id ASC, added_at ASC, id ASC;`
      );
      return rows.map((row) => ({
        id: row.id,
        collectionId: row.collection_id,
        itemId: row.item_id,
        addedAt: row.added_at,
      }));
    },

    async addItem(collectionId, itemId) {
      const membershipId = generateId();
      const addedAt = now();

      try {
        // Never use INSERT OR IGNORE so foreign key constraint violations throw.
        const result = await executor.run(
          `INSERT INTO collection_items (id, collection_id, item_id, added_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(collection_id, item_id) DO NOTHING;`,
          [membershipId, collectionId, itemId, addedAt]
        );

        return {
          added: result.changes > 0,
          membershipId: result.changes > 0 ? membershipId : null,
        };
      } catch (error) {
        if (isForeignKeyConstraintError(error)) {
          throw new RepositoryError(
            'VALIDATION',
            'Selected collection or item does not exist.'
          );
        }
        throw error;
      }
    },

    async addItems(collectionId, itemIds) {
      const uniqueItemIds = [...new Set(itemIds)].sort((a, b) =>
        a.localeCompare(b)
      );
      if (uniqueItemIds.length === 0) {
        return { addedCount: 0 };
      }

      try {
        return await executor.withTransaction(async (tx) => {
          let addedCount = 0;

          for (const itemId of uniqueItemIds) {
            const result = await tx.run(
              `INSERT INTO collection_items (id, collection_id, item_id, added_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(collection_id, item_id) DO NOTHING;`,
              [generateId(), collectionId, itemId, now()]
            );
            addedCount += result.changes;
          }

          return { addedCount };
        });
      } catch (error) {
        if (isForeignKeyConstraintError(error)) {
          throw new RepositoryError(
            'VALIDATION',
            'Selected collection or item does not exist.'
          );
        }
        throw error;
      }
    },

    async removeItem(collectionId, itemId) {
      const result = await executor.run(
        `DELETE FROM collection_items
         WHERE collection_id = ? AND item_id = ?;`,
        [collectionId, itemId]
      );
      return result.changes > 0;
    },

    async setItemCollections(itemId, collectionIds) {
      const desiredIds = new Set(collectionIds);

      try {
        await executor.withTransaction(async (tx) => {
          const existingRows = await tx.getAll<{ collection_id: string }>(
            'SELECT collection_id FROM collection_items WHERE item_id = ?;',
            [itemId]
          );
          const existingIds = new Set(
            existingRows.map((row) => row.collection_id)
          );

          for (const existingId of existingIds) {
            if (!desiredIds.has(existingId)) {
              await tx.run(
                `DELETE FROM collection_items
                 WHERE collection_id = ? AND item_id = ?;`,
                [existingId, itemId]
              );
            }
          }

          const toInsert = [...desiredIds]
            .filter((collectionId) => !existingIds.has(collectionId))
            .sort((a, b) => a.localeCompare(b));

          for (const collectionId of toInsert) {
            await tx.run(
              `INSERT INTO collection_items (id, collection_id, item_id, added_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(collection_id, item_id) DO NOTHING;`,
              [generateId(), collectionId, itemId, now()]
            );
          }
        });
      } catch (error) {
        if (isForeignKeyConstraintError(error)) {
          throw new RepositoryError(
            'VALIDATION',
            'Selected collection or item does not exist.'
          );
        }
        throw error;
      }
    },
  };
}
