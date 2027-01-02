import { create } from 'zustand';

import {
  DEFAULT_GEMINI_DIMENSIONS,
  DEFAULT_GEMINI_MODEL_ID,
} from '@/data/repositories/preferences-repository';
import type {
  EmbeddingProviderConfig,
  EmbeddingStatusCounts,
  SearchMode,
} from '@/data/repositories/types';
import type { SyncPausedReason, SyncStatus } from '@/services/embedding/types';

export const DEFAULT_PROVIDER_CONFIG: EmbeddingProviderConfig = {
  provider: 'gemini',
  modelId: DEFAULT_GEMINI_MODEL_ID,
  dimensions: DEFAULT_GEMINI_DIMENSIONS,
  customBaseUrl: '',
  customThresholdPreset: 'balanced',
};

export const EMPTY_EMBEDDING_COUNTS: EmbeddingStatusCounts = {
  totalItems: 0,
  indexedActive: 0,
  pendingActive: 0,
  failedActive: 0,
  unindexed: 0,
  contentChanged: 0,
  modelChanged: 0,
  estimatedDeltaTokens: 0,
};

type SearchState = {
  isHydrated: boolean;
  vectorSearchEnabled: boolean;
  consentAccepted: boolean;
  searchMode: SearchMode;
  providerConfig: EmbeddingProviderConfig;
  hasApiKey: boolean;
  isOnline: boolean;
  syncStatus: SyncStatus;
  pausedReason: SyncPausedReason;
  lastSyncError: string | null;
  statusCounts: EmbeddingStatusCounts;

  hydrate: (state: {
    vectorSearchEnabled: boolean;
    consentAccepted: boolean;
    searchMode: SearchMode;
    providerConfig: EmbeddingProviderConfig;
    hasApiKey: boolean;
    statusCounts: EmbeddingStatusCounts;
  }) => void;
  setVectorSearchEnabled: (enabled: boolean) => void;
  setConsentAccepted: (accepted: boolean) => void;
  setSearchMode: (mode: SearchMode) => void;
  setProviderConfig: (config: EmbeddingProviderConfig) => void;
  setHasApiKey: (hasApiKey: boolean) => void;
  setIsOnline: (isOnline: boolean) => void;
  setSyncState: (state: {
    syncStatus: SyncStatus;
    pausedReason: SyncPausedReason;
    lastSyncError?: string | null;
  }) => void;
  setStatusCounts: (counts: EmbeddingStatusCounts) => void;
};

/**
 * Lightweight UI coordinator for Vector Search configuration and foreground sync status.
 * SQLite (`preferences` + `item_embeddings`) and `expo-secure-store` remain the sources of truth.
 */
export const useSearchStore = create<SearchState>((set) => ({
  isHydrated: false,
  vectorSearchEnabled: false,
  consentAccepted: false,
  searchMode: 'normal',
  providerConfig: DEFAULT_PROVIDER_CONFIG,
  hasApiKey: false,
  isOnline: true,
  syncStatus: 'idle',
  pausedReason: 'disabled',
  lastSyncError: null,
  statusCounts: EMPTY_EMBEDDING_COUNTS,

  hydrate: (next) =>
    set({
      isHydrated: true,
      vectorSearchEnabled: next.vectorSearchEnabled,
      consentAccepted: next.consentAccepted,
      searchMode: next.vectorSearchEnabled ? next.searchMode : 'normal',
      providerConfig: next.providerConfig,
      hasApiKey: next.hasApiKey,
      statusCounts: next.statusCounts,
    }),

  setVectorSearchEnabled: (vectorSearchEnabled) =>
    set((state) => ({
      vectorSearchEnabled,
      searchMode: vectorSearchEnabled ? state.searchMode : 'normal',
    })),

  setConsentAccepted: (consentAccepted) => set({ consentAccepted }),

  setSearchMode: (searchMode) =>
    set((state) => ({
      searchMode: state.vectorSearchEnabled ? searchMode : 'normal',
    })),

  setProviderConfig: (providerConfig) => set({ providerConfig }),

  setHasApiKey: (hasApiKey) => set({ hasApiKey }),

  setIsOnline: (isOnline) => set({ isOnline }),

  setSyncState: ({ syncStatus, pausedReason, lastSyncError }) =>
    set((state) => ({
      syncStatus,
      pausedReason,
      lastSyncError:
        lastSyncError !== undefined ? lastSyncError : state.lastSyncError,
    })),

  setStatusCounts: (statusCounts) => set({ statusCounts }),
}));
