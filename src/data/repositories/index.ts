import { getDatabaseExecutor } from '@/data/database/client';
import type { DatabaseExecutor } from '@/data/database/executor';
import { createCategoryRepository } from './category-repository';
import { createCollectionRepository } from './collection-repository';
import { createEmbeddingRepository } from './embedding-repository';
import { createExportRepository } from './export-repository';
import { createItemImageRepository } from './item-image-repository';
import { createItemRepository } from './item-repository';
import { createPreferencesRepository } from './preferences-repository';
import { createTypeRepository } from './type-repository';
import type { Repositories, RepositoryDependencies } from './types';

export function createRepositories(
  executor: DatabaseExecutor,
  deps: RepositoryDependencies = {}
): Repositories {
  const categories = createCategoryRepository(executor, deps);
  const types = createTypeRepository(executor, deps);
  const items = createItemRepository(executor, deps);
  const itemImages = createItemImageRepository(executor, deps);
  const collections = createCollectionRepository(executor, deps);
  const embeddings = createEmbeddingRepository(executor, deps);
  const preferences = createPreferencesRepository(executor);
  const exportData = createExportRepository({
    categories,
    types,
    items,
    collections,
    preferences,
    now: deps.now,
  });

  return {
    categories,
    types,
    items,
    itemImages,
    collections,
    embeddings,
    preferences,
    exportData,
  };
}

let cachedExecutor: DatabaseExecutor | null = null;
let cachedRepositories: Repositories | null = null;

/**
 * Returns repository instances bound to the initialized SQLite executor.
 */
export function getRepositories(): Repositories {
  const executor = getDatabaseExecutor();
  if (cachedExecutor !== executor || !cachedRepositories) {
    cachedExecutor = executor;
    cachedRepositories = createRepositories(executor);
  }
  return cachedRepositories;
}

export * from './category-repository';
export * from './collection-repository';
export * from './embedding-repository';
export * from './export-repository';
export * from './item-image-repository';
export * from './item-repository';
export * from './preferences-repository';
export * from './type-repository';
export * from './types';
export * from './vector-index';
