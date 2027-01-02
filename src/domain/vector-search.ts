import type { ItemQueryParams } from '@/domain/filters';
import type { ItemWithDetails } from '@/domain/models';
import type {
  EmbeddingProviderConfig,
  EmbeddingRepository,
  ItemRepository,
} from '@/data/repositories/types';
import type { VectorIndex } from '@/data/repositories/vector-index';
import type { QueryEmbeddingCache } from '@/services/embedding/query-cache';
import type { EmbeddingApiAdapter } from '@/services/embedding/types';
import { buildEmbeddingModelKey, truncateCanonicalInput } from '@/utils/hash';
import { resolveMinSimilarityThreshold } from '@/utils/vector';

export type VectorSearchParams = Omit<ItemQueryParams, 'search'> & {
  query: string;
  providerConfig: EmbeddingProviderConfig;
  limit?: number;
};

export type VectorSearchResult = {
  items: ItemWithDetails[];
  queryVector: Float32Array;
  modelKey: string;
  dimensions: number;
  fromCache: boolean;
  indexedCount: number;
  scoresByItemId: Map<string, number>;
};

export type VectorSearchDeps = {
  items: ItemRepository;
  embeddings: EmbeddingRepository;
  vectorIndex: VectorIndex;
  queryCache: QueryEmbeddingCache;
  getAdapter: () => EmbeddingApiAdapter;
};

function resolveConfiguredModelKey(config: EmbeddingProviderConfig): string {
  return buildEmbeddingModelKey({
    provider: config.provider,
    modelId: config.modelId,
    dimensions: config.dimensions,
    customBaseUrl: config.customBaseUrl,
  });
}

/**
 * Re-scores already-cached query vector locally against structured SQL candidates.
 * Fires ZERO API calls — used when filters or `dataVersion` change after a submit.
 */
export async function rescoreWithCachedQueryVector(
  deps: Pick<VectorSearchDeps, 'items' | 'vectorIndex'>,
  params: {
    queryVector: Float32Array;
    modelKey: string;
    providerConfig: EmbeddingProviderConfig;
    filterParams: Omit<ItemQueryParams, 'search'>;
    limit?: number;
  }
): Promise<{
  items: ItemWithDetails[];
  indexedCount: number;
  scoresByItemId: Map<string, number>;
}> {
  const dimensions = params.queryVector.length;
  await deps.vectorIndex.ensureLoaded(params.modelKey, dimensions);
  const loadedInfo = deps.vectorIndex.getLoadedInfo();
  const indexedCount = loadedInfo?.count ?? 0;

  // Strictly structured SQL filters only — NEVER pass the free-text query to FTS5 MATCH.
  const candidateIdList = await deps.items.queryCandidateIds(params.filterParams);
  if (candidateIdList.length === 0) {
    return { items: [], indexedCount, scoresByItemId: new Map() };
  }

  const minScore = resolveMinSimilarityThreshold({
    provider: params.providerConfig.provider,
    modelId: params.providerConfig.modelId,
    dimensions,
    customThresholdPreset: params.providerConfig.customThresholdPreset,
  });

  const matches = deps.vectorIndex.search({
    modelKey: params.modelKey,
    queryVector: params.queryVector,
    candidateIds: new Set(candidateIdList),
    minScore,
    limit: params.limit,
  });

  if (matches.length === 0) {
    return { items: [], indexedCount, scoresByItemId: new Map() };
  }

  const orderedIds = matches.map((m) => m.itemId);
  const items = await deps.items.getByIds(orderedIds);
  const scoresByItemId = new Map<string, number>();
  for (const match of matches) {
    scoresByItemId.set(match.itemId, match.score);
  }

  return { items, indexedCount, scoresByItemId };
}

/**
 * Executes a submit-triggered Vector Search query:
 * 1. Resolves query embedding (LRU cache -> API adapter with AbortSignal).
 * 2. Pre-filters candidate IDs using structured SQL filters only (no FTS5 MATCH).
 * 3. Scores active-model vectors locally via dot product with calibrated minScore.
 */
export async function runVectorSearch(
  deps: VectorSearchDeps,
  params: VectorSearchParams,
  signal?: AbortSignal
): Promise<VectorSearchResult> {
  const trimmedQuery = truncateCanonicalInput(params.query);
  if (trimmedQuery.length === 0) {
    return {
      items: [],
      queryVector: new Float32Array(0),
      modelKey: resolveConfiguredModelKey(params.providerConfig),
      dimensions: params.providerConfig.dimensions ?? 0,
      fromCache: true,
      indexedCount: 0,
      scoresByItemId: new Map(),
    };
  }

  const modelKey = resolveConfiguredModelKey(params.providerConfig);
  const cachedVector = deps.queryCache.get(modelKey, trimmedQuery);

  let queryVector: Float32Array;
  let fromCache = false;

  if (cachedVector !== null) {
    queryVector = cachedVector;
    fromCache = true;
  } else {
    const adapter = deps.getAdapter();
    queryVector = await adapter.embedQuery(trimmedQuery, signal);
    deps.queryCache.set(modelKey, trimmedQuery, queryVector);
  }

  const filterParams: Omit<ItemQueryParams, 'search'> = {
    collectionId: params.collectionId,
    sidebarCategoryId: params.sidebarCategoryId,
    includeSubcategories: params.includeSubcategories,
    filters: params.filters,
  };

  const scored = await rescoreWithCachedQueryVector(deps, {
    queryVector,
    modelKey,
    providerConfig: params.providerConfig,
    filterParams,
    limit: params.limit,
  });

  return {
    items: scored.items,
    queryVector,
    modelKey,
    dimensions: queryVector.length,
    fromCache,
    indexedCount: scored.indexedCount,
    scoresByItemId: scored.scoresByItemId,
  };
}
