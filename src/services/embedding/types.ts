import type {
  EmbeddingProviderConfig,
  EmbeddingProviderId,
} from '@/data/repositories/types';

export const QUERY_TIMEOUT_MS = 10_000;
export const BATCH_TIMEOUT_MS = 25_000;
export const MAX_AUTO_RETRIES = 5;
export const BACKOFF_SCHEDULE_MS = [
  30_000, // 30s
  120_000, // 2m
  600_000, // 10m
  3_600_000, // 1h
] as const;

export type EmbeddingErrorKind =
  | 'offline'
  | 'auth'
  | 'rate_limit'
  | 'timeout'
  | 'server'
  | 'bad_request'
  | 'context_length'
  | 'invalid_vector';

export class EmbeddingApiError extends Error {
  readonly kind: EmbeddingErrorKind;
  readonly statusCode: number | null;
  readonly retryAfterMs: number | null;

  constructor(
    kind: EmbeddingErrorKind,
    message: string,
    options: { statusCode?: number | null; retryAfterMs?: number | null } = {}
  ) {
    super(message);
    this.name = 'EmbeddingApiError';
    this.kind = kind;
    this.statusCode = options.statusCode ?? null;
    this.retryAfterMs = options.retryAfterMs ?? null;
  }
}

export interface EmbeddingApiAdapter {
  readonly provider: EmbeddingProviderId;
  readonly modelKey: string;
  readonly expectedDimensions: number | null;
  embedDocuments(
    texts: readonly string[],
    signal?: AbortSignal
  ): Promise<Float32Array[]>;
  embedQuery(text: string, signal?: AbortSignal): Promise<Float32Array>;
  testConnection(signal?: AbortSignal): Promise<{ dimensions: number }>;
}

export type SyncStatus = 'idle' | 'syncing' | 'paused';

export type SyncPausedReason =
  | 'disabled'
  | 'no_consent'
  | 'missing_key'
  | 'offline'
  | 'auth'
  | 'rate_limited'
  | null;

export type EmbeddingProviderPreset = {
  id: EmbeddingProviderId;
  label: string;
  defaultModelId: string;
  defaultDimensions: number | null;
  selectableDimensions: readonly number[];
  pricePerMillionTokensUsd: number | null;
  batchSize: number;
  requiresApiKey: boolean;
};

export type { EmbeddingProviderConfig, EmbeddingProviderId };
