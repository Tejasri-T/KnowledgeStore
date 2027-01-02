import type { DatabaseExecutor } from '@/data/database/executor';
import type { ItemImage } from '@/domain/models';
import { RepositoryError } from '@/domain/validation';
import { nowIsoString } from '@/utils/date';
import { createId } from '@/utils/id';
import type {
  CreateItemImageInput,
  ItemImageRepository,
  RepositoryDependencies,
} from './types';

type ItemImageRow = {
  id: string;
  item_id: string;
  file_path: string;
  mime_type: string | null;
  width: number | null;
  height: number | null;
  sort_order: number;
  created_at: string;
};

function mapItemImageRow(row: ItemImageRow): ItemImage {
  return {
    id: row.id,
    itemId: row.item_id,
    filePath: row.file_path,
    mimeType: row.mime_type,
    width: row.width,
    height: row.height,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

function isForeignKeyConstraintError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /FOREIGN KEY constraint failed/i.test(error.message)
  );
}

function normalizePositiveDimension(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(value);
}

export function createItemImageRepository(
  executor: DatabaseExecutor,
  deps: RepositoryDependencies = {}
): ItemImageRepository {
  const generateId = deps.generateId ?? createId;
  const now = deps.now ?? nowIsoString;

  return {
    async listForItem(itemId: string): Promise<ItemImage[]> {
      const rows = await executor.getAll<ItemImageRow>(
        `SELECT *
         FROM item_images
         WHERE item_id = ?
         ORDER BY sort_order ASC, created_at ASC, id ASC;`,
        [itemId]
      );
      return rows.map(mapItemImageRow);
    },

    async addMany(
      itemId: string,
      images: readonly CreateItemImageInput[]
    ): Promise<ItemImage[]> {
      if (images.length === 0) {
        return [];
      }

      const normalized: {
        id: string;
        filePath: string;
        mimeType: string | null;
        width: number | null;
        height: number | null;
      }[] = [];

      for (const image of images) {
        const filePath = image.filePath.trim();
        if (filePath.length === 0) {
          throw new RepositoryError('VALIDATION', 'Image path cannot be empty.');
        }
        const trimmedMime = image.mimeType?.trim() ?? '';
        normalized.push({
          id: image.id?.trim() || generateId(),
          filePath,
          mimeType: trimmedMime.length > 0 ? trimmedMime : null,
          width: normalizePositiveDimension(image.width),
          height: normalizePositiveDimension(image.height),
        });
      }

      try {
        return await executor.withTransaction(async (tx) => {
          const maxRow = await tx.getFirst<{ max_order: number | null }>(
            `SELECT MAX(sort_order) AS max_order
             FROM item_images
             WHERE item_id = ?;`,
            [itemId]
          );
          let nextOrder =
            maxRow?.max_order !== null && maxRow?.max_order !== undefined
              ? maxRow.max_order + 1
              : 0;

          const created: ItemImage[] = [];

          for (const entry of normalized) {
            const createdAt = now();
            const sortOrder = nextOrder++;

            await tx.run(
              `INSERT INTO item_images (
                 id,
                 item_id,
                 file_path,
                 mime_type,
                 width,
                 height,
                 sort_order,
                 created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
              [
                entry.id,
                itemId,
                entry.filePath,
                entry.mimeType,
                entry.width,
                entry.height,
                sortOrder,
                createdAt,
              ]
            );

            created.push({
              id: entry.id,
              itemId,
              filePath: entry.filePath,
              mimeType: entry.mimeType,
              width: entry.width,
              height: entry.height,
              sortOrder,
              createdAt,
            });
          }

          return created;
        });
      } catch (error) {
        if (isForeignKeyConstraintError(error)) {
          throw new RepositoryError('VALIDATION', 'Selected item does not exist.');
        }
        throw error;
      }
    },

    async delete(id: string): Promise<ItemImage | null> {
      return await executor.withTransaction(async (tx) => {
        const existing = await tx.getFirst<ItemImageRow>(
          'SELECT * FROM item_images WHERE id = ?;',
          [id]
        );
        if (!existing) {
          return null;
        }
        await tx.run('DELETE FROM item_images WHERE id = ?;', [id]);
        return mapItemImageRow(existing);
      });
    },
  };
}
