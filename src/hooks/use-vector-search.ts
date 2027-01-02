import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { getRepositories } from '@/data/repositories';
import type { SearchMode } from '@/data/repositories/types';
import type { ItemQueryParams } from '@/domain/filters';
import type { ItemWithDetails } from '@/domain/models';
import {
  rescoreWithCachedQueryVector,
  runVectorSearch,
} from '@/domain/vector-search';
import {
  createEmbeddingApiAdapter,
  EMBEDDING_PROVIDER_PRESETS,
  EmbeddingApiError,
  getEmbeddingApiKey,
  getSharedQueryCache,
  getSharedVectorIndex,
} from '@/services/embedding';
import { useSearchStore } from '@/store/search-store';
import { hasSearchText } from '@/utils/fts';
import { buildEmbeddingModelKey } from '@/utils/hash';

type CachedQueryVector = {
  query: string;
  modelKey: string;
  vector: Float32Array;
};

export type UseVectorSearchParams = {
  searchText: string;
  filterParams: Omit<ItemQueryParams, 'search'>;
  dataVersion: number;
};

export function useVectorSearch({
  searchText,
  filterParams,
  dataVersion,
}: UseVectorSearchParams) {
  const vectorSearchEnabled = useSearchStore((s) => s.vectorSearchEnabled);
  const consentAccepted = useSearchStore((s) => s.consentAccepted);
  const storedSearchMode = useSearchStore((s) => s.searchMode);
  const setStoreSearchMode = useSearchStore((s) => s.setSearchMode);
  const providerConfig = useSearchStore((s) => s.providerConfig);
  const hasApiKey = useSearchStore((s) => s.hasApiKey);
  const isOnline = useSearchStore((s) => s.isOnline);
  const statusCounts = useSearchStore((s) => s.statusCounts);

  const activeMode: SearchMode = vectorSearchEnabled ? storedSearchMode : 'normal';
  const preset = EMBEDDING_PROVIDER_PRESETS[providerConfig.provider];
  const isCustomIncomplete =
    providerConfig.provider === 'custom' &&
    (providerConfig.customBaseUrl.trim().length === 0 ||
      providerConfig.modelId.trim().length === 0);
  const needsSetup =
    !vectorSearchEnabled ||
    !consentAccepted ||
    (preset.requiresApiKey && !hasApiKey) ||
    isCustomIncomplete;
  const setupMessage = !vectorSearchEnabled || !consentAccepted
    ? 'Enable Vector Search and accept privacy & billing consent in Settings to use semantic search.'
    : isCustomIncomplete
      ? 'Configure your Custom endpoint Base URL and Model ID in Settings to use Vector Search.'
      : `Add your ${preset.label} API key in Settings to use Vector Search.`;

  const activeModelKey = useMemo(
    () =>
      buildEmbeddingModelKey({
        provider: providerConfig.provider,
        modelId: providerConfig.modelId,
        dimensions: providerConfig.dimensions,
        customBaseUrl: providerConfig.customBaseUrl,
      }),
    [providerConfig]
  );

  const [submittedQuery, setSubmittedQuery] = useState('');
  const [cachedVector, setCachedVector] = useState<CachedQueryVector | null>(null);
  const [vectorItems, setVectorItems] = useState<ItemWithDetails[]>([]);
  const [isVectorLoading, setIsVectorLoading] = useState(false);
  const [vectorError, setVectorError] = useState<string | null>(null);
  const [indexedCount, setIndexedCount] = useState<number>(statusCounts.indexedActive);

  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  const abortActive = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const clearVectorState = useCallback(() => {
    abortActive();
    requestIdRef.current += 1;
    setSubmittedQuery('');
    setCachedVector(null);
    setVectorItems([]);
    setVectorError(null);
    setIsVectorLoading(false);
  }, [abortActive]);

  // Clear results immediately when the search input is emptied in Vector mode.
  useEffect(() => {
    if (activeMode === 'vector' && !hasSearchText(searchText)) {
      clearVectorState();
    }
  }, [activeMode, searchText, clearVectorState]);

  // Invalidate cached query vector when provider/model/dimensions change.
  useEffect(() => {
    if (cachedVector && cachedVector.modelKey !== activeModelKey) {
      clearVectorState();
    }
  }, [activeModelKey, cachedVector, clearVectorState]);

  // Abort any in-flight request on unmount.
  useEffect(() => {
    return () => {
      abortActive();
    };
  }, [abortActive]);

  const setMode = useCallback(
    (nextMode: SearchMode) => {
      if (nextMode === activeMode) {
        return;
      }
      abortActive();
      setVectorError(null);
      setIsVectorLoading(false);
      setStoreSearchMode(nextMode);
    },
    [activeMode, abortActive, setStoreSearchMode]
  );

  const switchToNormalMode = useCallback(() => {
    setMode('normal');
  }, [setMode]);

  const submitVectorSearch = useCallback(
    async (overrideText?: string) => {
      const trimmed = (overrideText ?? searchText).trim();
      if (trimmed.length === 0) {
        clearVectorState();
        return;
      }

      abortActive();
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;

      setSubmittedQuery(trimmed);
      setVectorError(null);

      if (!consentAccepted) {
        setVectorItems([]);
        setVectorError(
          'Accept Vector Search privacy & billing consent in Settings to run semantic searches.'
        );
        return;
      }

      const preset = EMBEDDING_PROVIDER_PRESETS[providerConfig.provider];
      if (preset.requiresApiKey && !hasApiKey) {
        setVectorItems([]);
        setVectorError(
          `Add your ${preset.label} API key in Settings to use Vector Search.`
        );
        return;
      }

      if (
        providerConfig.provider === 'custom' &&
        (providerConfig.customBaseUrl.trim().length === 0 ||
          providerConfig.modelId.trim().length === 0)
      ) {
        setVectorItems([]);
        setVectorError(
          'Configure your Custom endpoint Base URL and Model ID in Settings.'
        );
        return;
      }

      if (!isOnline) {
        setVectorItems([]);
        setVectorError(
          'You appear to be offline. Vector Search requires internet to embed your query.'
        );
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setIsVectorLoading(true);

      try {
        const apiKey = await getEmbeddingApiKey(providerConfig.provider);
        const repos = getRepositories();
        const result = await runVectorSearch(
          {
            items: repos.items,
            embeddings: repos.embeddings,
            vectorIndex: getSharedVectorIndex(),
            queryCache: getSharedQueryCache(),
            getAdapter: () => createEmbeddingApiAdapter(providerConfig, apiKey),
          },
          {
            query: trimmed,
            providerConfig,
            ...filterParams,
          },
          controller.signal
        );

        if (requestIdRef.current !== requestId) {
          return;
        }

        setCachedVector({
          query: trimmed,
          modelKey: result.modelKey,
          vector: result.queryVector,
        });
        setVectorItems(result.items);
        setIndexedCount(result.indexedCount);
        setVectorError(null);
      } catch (error: unknown) {
        if (requestIdRef.current !== requestId) {
          return;
        }
        if (error instanceof Error && error.name === 'AbortError') {
          return;
        }
        const message =
          error instanceof EmbeddingApiError
            ? error.message
            : error instanceof Error && error.message.trim().length > 0
              ? error.message
              : 'Could not complete Vector Search. Please try again.';
        setVectorItems([]);
        setVectorError(message);
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        if (requestIdRef.current === requestId) {
          setIsVectorLoading(false);
        }
      }
    },
    [
      searchText,
      clearVectorState,
      abortActive,
      consentAccepted,
      providerConfig,
      hasApiKey,
      isOnline,
      filterParams,
    ]
  );

  // Re-score locally with 0 extra API calls when filters or indexed data change after a submit.
  useEffect(() => {
    if (
      activeMode !== 'vector' ||
      cachedVector === null ||
      cachedVector.modelKey !== activeModelKey
    ) {
      return;
    }

    let cancelled = false;
    const repos = getRepositories();

    void rescoreWithCachedQueryVector(
      {
        items: repos.items,
        vectorIndex: getSharedVectorIndex(),
      },
      {
        queryVector: cachedVector.vector,
        modelKey: cachedVector.modelKey,
        providerConfig,
        filterParams,
      }
    )
      .then((scored) => {
        if (!cancelled) {
          setVectorItems(scored.items);
          setIndexedCount(scored.indexedCount);
        }
      })
      .catch(() => {
        // Keep last valid results on transient local re-score errors.
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeMode,
    cachedVector,
    activeModelKey,
    providerConfig,
    filterParams,
    dataVersion,
  ]);

  const hasSubmitted = submittedQuery.length > 0;
  const isUnsubmitted =
    activeMode === 'vector' &&
    hasSearchText(searchText) &&
    searchText.trim() !== submittedQuery;

  const toggleVectorMode = useCallback(
    (nextOn: boolean): boolean => {
      if (!nextOn) {
        setMode('normal');
        return true;
      }
      if (needsSetup) {
        return false;
      }
      setMode('vector');
      return true;
    },
    [needsSetup, setMode]
  );

  return {
    activeMode,
    needsSetup,
    setupMessage,
    setMode,
    toggleVectorMode,
    switchToNormalMode,
    submittedQuery,
    hasSubmitted,
    isUnsubmitted,
    vectorItems,
    isVectorLoading,
    vectorError,
    indexedCount,
    submitVectorSearch,
    clearVectorState,
  };
}
