import { nowIsoString } from '@/utils/date';
import {
  EXPORT_SCHEMA_VERSION,
  type CategoryRepository,
  type CollectionRepository,
  type ExportPayload,
  type ExportRepository,
  type ItemRepository,
  type PreferencesRepository,
  type RepositoryDependencies,
  type TypeRepository,
} from './types';

export function createExportRepository(
  deps: {
    categories: CategoryRepository;
    types: TypeRepository;
    items: ItemRepository;
    collections: CollectionRepository;
    preferences: PreferencesRepository;
  } & Pick<RepositoryDependencies, 'now'>
): ExportRepository {
  const now = deps.now ?? nowIsoString;

  return {
    async buildBackupPayload(): Promise<ExportPayload> {
      const [
        categories,
        types,
        items,
        collections,
        collectionItems,
        preferences,
      ] = await Promise.all([
        deps.categories.list(),
        deps.types.list(),
        deps.items.query(),
        deps.collections.list(),
        deps.collections.listAllMemberships(),
        deps.preferences.getAll(),
      ]);

      return {
        schemaVersion: EXPORT_SCHEMA_VERSION,
        exportedAt: now(),
        categories,
        types,
        items: items.map((item) => ({
          id: item.id,
          name: item.name,
          typeId: item.typeId,
          categoryId: item.categoryId,
          description: item.description,
          url: item.url,
          keywords: item.keywords.map((keyword) => keyword.name),
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        })),
        collections,
        collectionItems,
        preferences,
      };
    },
  };
}
