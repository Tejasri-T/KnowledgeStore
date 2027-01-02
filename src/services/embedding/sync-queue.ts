import * as Network from 'expo-network';
import { AppState, type AppStateStatus } from 'react-native';

import { getRepositories } from '@/data/repositories';
import type {
  EmbeddingProviderConfig,
  EmbeddingProviderId,
  EmbeddingRepository,
} from '@/data/repositories/types';
import {
  createBlobVectorIndex,
  type VectorIndex,
} from '@/data/repositories/vector-index';
import { useLibraryStore } from '@/store/library-store';
import { useSearchStore } from '@/store/search-store';
import {
  buildEmbeddingModelKey,
  computeEmbeddingContentHash,
  prepareEmbeddingText,
} from '@/utils/hash';
import { float32ToBytes } from '@/utils/vector';
import {
  createEmbeddingApiAdapter,
  EMBEDDING_PROVIDER_PRESETS,
} from './adapters';
import { QueryEmbeddingCache } from './query-cache';
import {
  addEmbeddingApiKey,
  deleteEmbeddingApiKeyById,
  getEmbeddingApiKey,
  hasEmbeddingApiKey,
  type StoredApiKeyMeta,
} from './secret-store';
import {
  BACKOFF_SCHEDULE_MS,
  EmbeddingApiError,
  MAX_AUTO_RETRIES,
  type EmbeddingApiAdapter,
  type SyncPausedReason,
} from './types';

function computeBackoffMs(retryCount: number, retryAfterMs: number | null): number {
  if (retryAfterMs !== null && retryAfterMs > 0) {
    return retryAfterMs;
  }
  const index = Math.min(Math.max(0, retryCount - 1), BACKOFF_SCHEDULE_MS.length - 1);
  return BACKOFF_SCHEDULE_MS[index];
}

function resolveModelKey(config: EmbeddingProviderConfig): string {
  return buildEmbeddingModelKey({
    provider: config.provider,
    modelId: config.modelId,
    dimensions: config.dimensions,
    customBaseUrl: config.customBaseUrl,
  });
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export type EmbeddingSyncEngineDeps = {
  getEmbeddingRepo: () => EmbeddingRepository;
  getApiKey: (provider: EmbeddingProviderConfig['provider']) => Promise<string | null>;
  createAdapter: (
    config: EmbeddingProviderConfig,
    apiKey: string | null
  ) => EmbeddingApiAdapter;
  onDataUpdated: () => void;
  now?: () => Date;
};

/**
 * Core single-flight foreground sync processor.
 * Decoupled from RN listeners so the exact queue, retry, auth-pause, and race-guard
 * logic can be verified end-to-end in Node 24 tests.
 */
export function createEmbeddingSyncEngine(
  vectorIndex: VectorIndex,
  queryCache: QueryEmbeddingCache,
  deps: EmbeddingSyncEngineDeps
) {
  const nowFn = deps.now ?? (() => new Date());

  let running = false;
  let pendingNudge = false;
  let activeAbortController: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let isForeground = true;
  let isOnline = true;
  let authPausedForModelKey: string | null = null;

  function clearRetryTimer(): void {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function scheduleRetry(delayMs: number): void {
    clearRetryTimer();
    const bounded = Math.max(1000, Math.min(delayMs, 3_600_000));
    retryTimer = setTimeout(() => {
      retryTimer = null;
      nudge();
    }, bounded);
  }

  function abortInFlight(): void {
    clearRetryTimer();
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
  }

  function checkPreconditions(): SyncPausedReason {
    const state = useSearchStore.getState();
    if (!state.vectorSearchEnabled) {
      return 'disabled';
    }
    if (!state.consentAccepted) {
      return 'no_consent';
    }
    const preset = EMBEDDING_PROVIDER_PRESETS[state.providerConfig.provider];
    if (preset.requiresApiKey && !state.hasApiKey) {
      return 'missing_key';
    }
    if (
      state.providerConfig.provider === 'custom' &&
      (state.providerConfig.customBaseUrl.trim().length === 0 ||
        state.providerConfig.modelId.trim().length === 0)
    ) {
      return 'missing_key';
    }
    const activeModelKey = resolveModelKey(state.providerConfig);
    if (authPausedForModelKey === activeModelKey) {
      return 'auth';
    }
    if (!isOnline) {
      return 'offline';
    }
    return null;
  }

  async function refreshStatusCounts(): Promise<void> {
    try {
      const state = useSearchStore.getState();
      const modelKey = resolveModelKey(state.providerConfig);
      const counts = await deps.getEmbeddingRepo().getDeltaBreakdown(modelKey);
      useSearchStore.getState().setStatusCounts(counts);
    } catch {
      // Keep previous counts if DB is momentarily unavailable.
    }
  }

  async function drain(): Promise<void> {
    if (running) {
      pendingNudge = true;
      return;
    }

    const initialPause = checkPreconditions();
    if (initialPause !== null) {
      useSearchStore.getState().setSyncState({
        syncStatus: 'paused',
        pausedReason: initialPause,
        lastSyncError:
          initialPause === 'auth'
            ? useSearchStore.getState().lastSyncError
            : null,
      });
      await refreshStatusCounts();
      return;
    }

    if (!isForeground) {
      useSearchStore.getState().setSyncState({
        syncStatus: 'paused',
        pausedReason: null,
      });
      return;
    }

    running = true;
    const abortController = new AbortController();
    activeAbortController = abortController;

    useSearchStore.getState().setSyncState({
      syncStatus: 'syncing',
      pausedReason: null,
      lastSyncError: null,
    });

    try {
      const repo = deps.getEmbeddingRepo();

      while (isForeground && !abortController.signal.aborted) {
        const pausedReason = checkPreconditions();
        if (pausedReason !== null) {
          useSearchStore.getState().setSyncState({
            syncStatus: 'paused',
            pausedReason,
          });
          break;
        }

        const config = useSearchStore.getState().providerConfig;
        const modelKey = resolveModelKey(config);
        const batchSize = EMBEDDING_PROVIDER_PRESETS[config.provider].batchSize;
        const apiKey = await deps.getApiKey(config.provider);

        const candidates = await repo.listEligibleCandidates({
          modelKey,
          nowIso: nowFn().toISOString(),
          limit: batchSize,
        });

        if (candidates.length === 0) {
          useSearchStore.getState().setSyncState({
            syncStatus: 'idle',
            pausedReason: null,
            lastSyncError: null,
          });
          break;
        }

        const workItems: {
          id: string;
          text: string;
          contentHash: string;
          retryCount: number;
          existingDims: number | null;
        }[] = [];

        for (const candidate of candidates) {
          const text = prepareEmbeddingText({
            name: candidate.name,
            description: candidate.description,
            keywords: candidate.keywords,
          });
          if (text.length === 0) {
            continue;
          }
          const contentHash = computeEmbeddingContentHash(modelKey, text);

          // Skip unchanged ready items for active model.
          if (
            candidate.existingStatus === 'ready' &&
            candidate.existingModelKey === modelKey &&
            candidate.existingContentHash === contentHash
          ) {
            continue;
          }

          workItems.push({
            id: candidate.id,
            text,
            contentHash,
            retryCount:
              candidate.existingModelKey === modelKey ? candidate.retryCount : 0,
            existingDims: config.dimensions,
          });
        }

        if (workItems.length === 0) {
          useSearchStore.getState().setSyncState({
            syncStatus: 'idle',
            pausedReason: null,
            lastSyncError: null,
          });
          break;
        }

        const adapter = deps.createAdapter(config, apiKey);
        let vectors: Float32Array[];

        try {
          vectors = await adapter.embedDocuments(
            workItems.map((w) => w.text),
            abortController.signal
          );
        } catch (error) {
          if (isAbortError(error)) {
            break;
          }

          const apiError =
            error instanceof EmbeddingApiError
              ? error
              : new EmbeddingApiError(
                  'server',
                  error instanceof Error && error.message.trim().length > 0
                    ? error.message.slice(0, 200)
                    : 'Embedding request failed.'
                );

          if (apiError.kind === 'offline') {
            // Do not increment retry_count when offline.
            useSearchStore.getState().setSyncState({
              syncStatus: 'paused',
              pausedReason: 'offline',
              lastSyncError: apiError.message,
            });
            break;
          }

          if (apiError.kind === 'auth') {
            // Pause immediately without burning retries.
            authPausedForModelKey = modelKey;
            useSearchStore.getState().setSyncState({
              syncStatus: 'paused',
              pausedReason: 'auth',
              lastSyncError: apiError.message,
            });
            break;
          }

          if (
            apiError.kind === 'rate_limit' ||
            apiError.kind === 'timeout' ||
            apiError.kind === 'server'
          ) {
            let minDelayMs = 3_600_000;
            for (const item of workItems) {
              const nextRetry = item.retryCount + 1;
              const dims = item.existingDims ?? 1;
              if (nextRetry >= MAX_AUTO_RETRIES) {
                await repo.markFailed({
                  itemId: item.id,
                  modelKey,
                  dimensions: dims,
                  contentHash: item.contentHash,
                  retryCount: nextRetry,
                  lastError: apiError.message,
                });
              } else {
                const delayMs = computeBackoffMs(nextRetry, apiError.retryAfterMs);
                minDelayMs = Math.min(minDelayMs, delayMs);
                const nextRetryAt = new Date(
                  nowFn().getTime() + delayMs
                ).toISOString();
                await repo.markRetryableFailure({
                  itemId: item.id,
                  modelKey,
                  dimensions: dims,
                  contentHash: item.contentHash,
                  retryCount: nextRetry,
                  lastError: apiError.message,
                  nextRetryAt,
                });
              }
            }

            useSearchStore.getState().setSyncState({
              syncStatus: 'paused',
              pausedReason: apiError.kind === 'rate_limit' ? 'rate_limited' : null,
              lastSyncError: apiError.message,
            });
            if (minDelayMs < 3_600_000) {
              scheduleRetry(minDelayMs);
            }
            break;
          }

          // Terminal per-batch errors (context_length / invalid_vector / bad_request).
          for (const item of workItems) {
            await repo.markFailed({
              itemId: item.id,
              modelKey,
              dimensions: item.existingDims ?? 1,
              contentHash: item.contentHash,
              retryCount: item.retryCount + 1,
              lastError: apiError.message,
            });
          }

          useSearchStore.getState().setSyncState({
            syncStatus: 'idle',
            pausedReason: null,
            lastSyncError: apiError.message,
          });
          break;
        }

        // Race-condition guard: confirm active modelKey & item contentHash before storing each vector.
        const currentConfig = useSearchStore.getState().providerConfig;
        const currentModelKey = resolveModelKey(currentConfig);
        if (currentModelKey !== modelKey) {
          // Provider/model/dimensions changed mid-flight — discard batch safely.
          continue;
        }

        let wroteAny = false;
        for (let i = 0; i < workItems.length; i++) {
          const item = workItems[i];
          const vector = vectors[i];
          if (!vector) {
            continue;
          }

          const freshFields = await repo.getItemEmbeddingFields(item.id);
          if (!freshFields) {
            // Item deleted mid-flight.
            continue;
          }
          const freshText = prepareEmbeddingText(freshFields);
          const freshHash = computeEmbeddingContentHash(modelKey, freshText);
          if (freshHash !== item.contentHash) {
            // Item edited mid-flight — discard stale vector; next loop re-indexes it.
            continue;
          }

          await repo.saveReadyVector({
            itemId: item.id,
            modelKey,
            dimensions: vector.length,
            contentHash: item.contentHash,
            vector: float32ToBytes(vector),
          });
          vectorIndex.upsert(item.id, modelKey, vector);
          wroteAny = true;
        }

        await refreshStatusCounts();
        if (wroteAny) {
          deps.onDataUpdated();
        }
      }
    } finally {
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
      running = false;
      await refreshStatusCounts();

      if (pendingNudge && isForeground) {
        pendingNudge = false;
        void drain();
      }
    }
  }

  function nudge(): void {
    clearRetryTimer();
    if (running) {
      pendingNudge = true;
      return;
    }
    void drain();
  }

  function setForeground(next: boolean): void {
    isForeground = next;
    if (!next) {
      abortInFlight();
    } else {
      nudge();
    }
  }

  function setOnline(next: boolean): void {
    const wasOffline = !isOnline;
    isOnline = next;
    useSearchStore.getState().setIsOnline(next);
    if (!next) {
      abortInFlight();
      if (useSearchStore.getState().vectorSearchEnabled) {
        useSearchStore.getState().setSyncState({
          syncStatus: 'paused',
          pausedReason: 'offline',
        });
      }
    } else if (wasOffline && isForeground) {
      nudge();
    }
  }

  function clearAuthPause(): void {
    authPausedForModelKey = null;
  }

  function onItemDeleted(itemId: string): void {
    vectorIndex.remove(itemId);
    void refreshStatusCounts();
  }

  function onModelConfigChanged(): void {
    abortInFlight();
    authPausedForModelKey = null;
    vectorIndex.clear();
    queryCache.clear();
    void refreshStatusCounts();
  }

  return {
    drain,
    nudge,
    abortInFlight,
    setForeground,
    setOnline,
    clearAuthPause,
    onItemDeleted,
    onModelConfigChanged,
    refreshStatusCounts,
  };
}

// App-level singletons wired to the live SQLite repositories and Expo APIs.
let sharedVectorIndex: VectorIndex | null = null;
const sharedQueryCache = new QueryEmbeddingCache(80);
let engine: ReturnType<typeof createEmbeddingSyncEngine> | null = null;
let appStateSubscription: { remove: () => void } | null = null;
let networkSubscription: { remove: () => void } | null = null;

export function getSharedVectorIndex(): VectorIndex {
  if (!sharedVectorIndex) {
    sharedVectorIndex = createBlobVectorIndex(getRepositories().embeddings);
  }
  return sharedVectorIndex;
}

export function getSharedQueryCache(): QueryEmbeddingCache {
  return sharedQueryCache;
}

function getEngine() {
  if (!engine) {
    engine = createEmbeddingSyncEngine(
      getSharedVectorIndex(),
      sharedQueryCache,
      {
        getEmbeddingRepo: () => getRepositories().embeddings,
        getApiKey: getEmbeddingApiKey,
        createAdapter: createEmbeddingApiAdapter,
        onDataUpdated: () => {
          useLibraryStore.getState().bumpDataVersion();
        },
      }
    );
  }
  return engine;
}

export async function hydrateVectorSearch(): Promise<void> {
  const repos = getRepositories();
  const prefs = await repos.preferences.getVectorSearchPreferences();
  const hasKey = await hasEmbeddingApiKey(prefs.providerConfig.provider);
  const modelKey = resolveModelKey(prefs.providerConfig);
  const counts = await repos.embeddings.getDeltaBreakdown(modelKey);

  useSearchStore.getState().hydrate({
    vectorSearchEnabled: prefs.enabled,
    consentAccepted: prefs.consentAccepted,
    searchMode: prefs.searchMode,
    providerConfig: prefs.providerConfig,
    hasApiKey: hasKey,
    statusCounts: counts,
  });

  try {
    const netState = await Network.getNetworkStateAsync();
    const online =
      netState.isConnected !== false && netState.isInternetReachable !== false;
    getEngine().setOnline(online);
  } catch {
    getEngine().setOnline(true);
  }
}

export function startEmbeddingLifecycle(): () => void {
  const currentEngine = getEngine();
  currentEngine.setForeground(AppState.currentState === 'active');

  if (!appStateSubscription) {
    appStateSubscription = AppState.addEventListener(
      'change',
      (nextState: AppStateStatus) => {
        currentEngine.setForeground(nextState === 'active');
      }
    );
  }

  if (!networkSubscription) {
    try {
      networkSubscription = Network.addNetworkStateListener((netState) => {
        const online =
          netState.isConnected !== false &&
          netState.isInternetReachable !== false;
        currentEngine.setOnline(online);
      });
    } catch {
      // Defensive: keep app functional even if listener is unavailable.
    }
  }

  currentEngine.nudge();

  return () => {
    currentEngine.abortInFlight();
    appStateSubscription?.remove();
    appStateSubscription = null;
    networkSubscription?.remove();
    networkSubscription = null;
  };
}

export function notifyItemMutated(): void {
  if (!useSearchStore.getState().vectorSearchEnabled) {
    return;
  }
  getEngine().nudge();
}

export function notifyItemDeleted(itemId: string): void {
  getEngine().onItemDeleted(itemId);
}

export async function refreshEmbeddingStatusCounts(): Promise<void> {
  await getEngine().refreshStatusCounts();
}

export function syncNow(): void {
  getEngine().clearAuthPause();
  getEngine().nudge();
}

export async function setVectorSearchEnabled(enabled: boolean): Promise<void> {
  const repos = getRepositories();
  useSearchStore.getState().setVectorSearchEnabled(enabled);
  await repos.preferences.setVectorSearchPreferences({
    enabled,
    searchMode: enabled ? undefined : 'normal',
  });
  if (!enabled) {
    getEngine().abortInFlight();
    useSearchStore.getState().setSyncState({
      syncStatus: 'paused',
      pausedReason: 'disabled',
    });
  } else {
    getEngine().nudge();
  }
}

export async function acceptVectorSearchConsent(): Promise<void> {
  useSearchStore.getState().setConsentAccepted(true);
  await getRepositories().preferences.setVectorSearchPreferences({
    consentAccepted: true,
  });
  getEngine().nudge();
}

export async function setDefaultSearchMode(
  mode: 'normal' | 'vector'
): Promise<void> {
  useSearchStore.getState().setSearchMode(mode);
  await getRepositories().preferences.setVectorSearchPreferences({
    searchMode: mode,
  });
}

export async function updateEmbeddingProviderConfig(
  nextConfig: EmbeddingProviderConfig
): Promise<{ modelChanged: boolean }> {
  const prevConfig = useSearchStore.getState().providerConfig;
  const prevKey = resolveModelKey(prevConfig);
  const nextKey = resolveModelKey(nextConfig);
  const modelChanged = prevKey !== nextKey;

  await getRepositories().preferences.setVectorSearchPreferences({
    providerConfig: nextConfig,
  });

  const hasKey = await hasEmbeddingApiKey(nextConfig.provider);
  const store = useSearchStore.getState();
  store.setProviderConfig(nextConfig);
  store.setHasApiKey(hasKey);

  if (modelChanged) {
    getEngine().onModelConfigChanged();
  } else {
    await getEngine().refreshStatusCounts();
  }

  if (store.vectorSearchEnabled && store.consentAccepted) {
    getEngine().nudge();
  }

  return { modelChanged };
}

/**
 * Adds a new named API key without replacing existing keys.
 * Preserves `model_key` and all stored embeddings/caches; activates the new latest key immediately.
 */
export async function saveEmbeddingApiKey(
  provider: EmbeddingProviderId,
  input: { name: string; apiKey: string }
): Promise<StoredApiKeyMeta[]> {
  const keys = await addEmbeddingApiKey(provider, input);
  const currentProvider = useSearchStore.getState().providerConfig.provider;
  if (currentProvider === provider) {
    useSearchStore.getState().setHasApiKey(keys.length > 0);
    getEngine().clearAuthPause();
    getEngine().nudge();
  }
  return keys;
}

/**
 * Removes a single stored API key by ID without deleting items or local embeddings.
 * If other keys remain for this provider, the next latest key becomes active automatically.
 */
export async function removeEmbeddingApiKey(
  provider: EmbeddingProviderId,
  id: string
): Promise<StoredApiKeyMeta[]> {
  const remaining = await deleteEmbeddingApiKeyById(provider, id);
  const currentProvider = useSearchStore.getState().providerConfig.provider;
  if (currentProvider === provider) {
    const stillHasKey = remaining.length > 0;
    useSearchStore.getState().setHasApiKey(stillHasKey);
    if (stillHasKey) {
      getEngine().clearAuthPause();
      getEngine().nudge();
    } else {
      getEngine().abortInFlight();
      useSearchStore.getState().setSyncState({
        syncStatus: 'paused',
        pausedReason: 'missing_key',
      });
    }
  }
  return remaining;
}

export async function retryFailedEmbeddings(): Promise<number> {
  const config = useSearchStore.getState().providerConfig;
  const modelKey = resolveModelKey(config);
  const count = await getRepositories().embeddings.retryFailed(modelKey);
  getEngine().clearAuthPause();
  await getEngine().refreshStatusCounts();
  getEngine().nudge();
  return count;
}

export async function rebuildAllEmbeddings(): Promise<void> {
  getEngine().abortInFlight();
  getEngine().clearAuthPause();
  getSharedVectorIndex().clear();
  sharedQueryCache.clear();
  await getRepositories().embeddings.deleteAll();
  await getEngine().refreshStatusCounts();
  useLibraryStore.getState().bumpDataVersion();
  getEngine().nudge();
}

export async function deleteAllLocalEmbeddings(): Promise<number> {
  getEngine().abortInFlight();
  getSharedVectorIndex().clear();
  sharedQueryCache.clear();
  const removed = await getRepositories().embeddings.deleteAll();
  await getEngine().refreshStatusCounts();
  useLibraryStore.getState().bumpDataVersion();
  return removed;
}
