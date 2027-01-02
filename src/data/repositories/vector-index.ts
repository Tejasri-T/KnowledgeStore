import { bytesToFloat32, dotProduct, l2Normalize } from '@/utils/vector';
import type { EmbeddingRepository } from './types';

export type VectorSearchMatch = {
  itemId: string;
  score: number;
};

export interface VectorIndex {
  ensureLoaded(modelKey: string, dimensions: number): Promise<void>;
  upsert(itemId: string, modelKey: string, vector: Float32Array): void;
  remove(itemId: string): void;
  clear(): void;
  getLoadedInfo(): { modelKey: string; dimensions: number; count: number } | null;
  search(params: {
    modelKey: string;
    queryVector: Float32Array;
    candidateIds: ReadonlySet<string> | null;
    minScore: number;
    limit?: number;
  }): VectorSearchMatch[];
}

const LOAD_PAGE_SIZE = 500;

/**
 * Pure-TS in-memory vector index backed by SQLite BLOB storage.
 * Enforces strict active `(modelKey, dimensions)` isolation so stale-model vectors
 * can never enter similarity scoring.
 */
export function createBlobVectorIndex(
  embeddingRepo: EmbeddingRepository
): VectorIndex {
  let loadedModelKey: string | null = null;
  let loadedDimensions: number | null = null;
  let vectorsByItemId = new Map<string, Float32Array>();
  let loadingPromise: Promise<void> | null = null;

  function clearInternal(): void {
    loadedModelKey = null;
    loadedDimensions = null;
    vectorsByItemId = new Map();
    loadingPromise = null;
  }

  async function ensureLoaded(modelKey: string, dimensions: number): Promise<void> {
    if (
      loadedModelKey === modelKey &&
      loadedDimensions === dimensions &&
      loadingPromise === null
    ) {
      return;
    }

    if (
      loadingPromise !== null &&
      loadedModelKey === modelKey &&
      loadedDimensions === dimensions
    ) {
      return loadingPromise;
    }

    clearInternal();
    loadedModelKey = modelKey;
    loadedDimensions = dimensions;

    const loadTask = (async () => {
      const nextMap = new Map<string, Float32Array>();
      let offset = 0;

      while (true) {
        // Abort if invalidated or switched mid-load.
        if (loadedModelKey !== modelKey || loadedDimensions !== dimensions) {
          return;
        }

        const page = await embeddingRepo.listReadyVectorsPage({
          modelKey,
          dimensions,
          limit: LOAD_PAGE_SIZE,
          offset,
        });

        for (const row of page) {
          if (row.modelKey !== modelKey || row.dimensions !== dimensions) {
            continue;
          }
          try {
            const decoded = bytesToFloat32(row.vector, dimensions);
            nextMap.set(row.itemId, decoded);
          } catch {
            // Skip malformed BLOBs defensively; sync/rebuild can regenerate them.
          }
        }

        if (page.length < LOAD_PAGE_SIZE) {
          break;
        }
        offset += page.length;
      }

      if (loadedModelKey === modelKey && loadedDimensions === dimensions) {
        vectorsByItemId = nextMap;
      }
    })();

    loadingPromise = loadTask;
    try {
      await loadTask;
    } catch (error) {
      if (loadedModelKey === modelKey && loadedDimensions === dimensions) {
        clearInternal();
      }
      throw error;
    } finally {
      if (loadingPromise === loadTask) {
        loadingPromise = null;
      }
    }
  }

  function upsert(itemId: string, modelKey: string, vector: Float32Array): void {
    if (loadedModelKey !== modelKey || loadedDimensions !== vector.length) {
      return;
    }
    vectorsByItemId.set(itemId, l2Normalize(vector));
  }

  function remove(itemId: string): void {
    vectorsByItemId.delete(itemId);
  }

  function getLoadedInfo() {
    if (loadedModelKey === null || loadedDimensions === null) {
      return null;
    }
    return {
      modelKey: loadedModelKey,
      dimensions: loadedDimensions,
      count: vectorsByItemId.size,
    };
  }

  function search(params: {
    modelKey: string;
    queryVector: Float32Array;
    candidateIds: ReadonlySet<string> | null;
    minScore: number;
    limit?: number;
  }): VectorSearchMatch[] {
    if (
      loadedModelKey !== params.modelKey ||
      loadedDimensions !== params.queryVector.length
    ) {
      return [];
    }

    const normalizedQuery = l2Normalize(params.queryVector);
    const matches: VectorSearchMatch[] = [];

    if (params.candidateIds !== null) {
      for (const itemId of params.candidateIds) {
        const stored = vectorsByItemId.get(itemId);
        if (!stored) {
          continue;
        }
        const score = dotProduct(normalizedQuery, stored);
        if (score >= params.minScore) {
          matches.push({ itemId, score });
        }
      }
    } else {
      for (const [itemId, stored] of vectorsByItemId.entries()) {
        const score = dotProduct(normalizedQuery, stored);
        if (score >= params.minScore) {
          matches.push({ itemId, score });
        }
      }
    }

    matches.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0;
    });

    if (params.limit !== undefined && params.limit > 0) {
      return matches.slice(0, params.limit);
    }

    return matches;
  }

  return {
    ensureLoaded,
    upsert,
    remove,
    clear: clearInternal,
    getLoadedInfo,
    search,
  };
}
