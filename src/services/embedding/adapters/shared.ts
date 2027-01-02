import { l2Normalize, validateVector } from '@/utils/vector';
import { EmbeddingApiError } from '../types';

export function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(seconds * 1000, 3_600_000);
    }
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const delta = dateMs - Date.now();
    return delta > 0 ? Math.min(delta, 3_600_000) : 0;
  }
  return null;
}

export function looksLikeContextLengthError(rawText: string): boolean {
  const lower = rawText.toLowerCase();
  return (
    lower.includes('maximum context length') ||
    lower.includes('token limit') ||
    lower.includes('too many tokens') ||
    lower.includes('input is too long') ||
    lower.includes('exceeds the maximum') ||
    lower.includes('payload size exceeds')
  );
}

/**
 * Classifies non-OK HTTP responses without exposing raw provider error bodies or secrets.
 */
export function classifyHttpError(
  status: number,
  retryAfterHeader: string | null,
  rawErrorText: string,
  providerLabel: string
): EmbeddingApiError {
  if (status === 401 || status === 403) {
    return new EmbeddingApiError(
      'auth',
      `Authentication failed with ${providerLabel} (HTTP ${status}). Please check your API key.`,
      { statusCode: status }
    );
  }

  if (status === 429) {
    return new EmbeddingApiError(
      'rate_limit',
      `${providerLabel} rate limit reached (HTTP 429). Sync will retry automatically.`,
      { statusCode: status, retryAfterMs: parseRetryAfterMs(retryAfterHeader) }
    );
  }

  if (status >= 500) {
    return new EmbeddingApiError(
      'server',
      `${providerLabel} is temporarily unavailable (HTTP ${status}).`,
      { statusCode: status }
    );
  }

  if (status === 400 && looksLikeContextLengthError(rawErrorText)) {
    return new EmbeddingApiError(
      'context_length',
      `Item text exceeded ${providerLabel}'s maximum input length.`,
      { statusCode: status }
    );
  }

  if (status === 404) {
    return new EmbeddingApiError(
      'bad_request',
      `${providerLabel} endpoint or model was not found (HTTP 404). Check model ID and URL.`,
      { statusCode: status }
    );
  }

  return new EmbeddingApiError(
    'bad_request',
    `${providerLabel} rejected the request (HTTP ${status}).`,
    { statusCode: status }
  );
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (timedOut) {
      throw new EmbeddingApiError(
        'timeout',
        'Embedding API request timed out. Please try again.'
      );
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    throw new EmbeddingApiError(
      'offline',
      'Unable to reach the embedding API. Check your internet connection.'
    );
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function validateAndNormalizeApiVector(
  raw: unknown,
  expectedDimensions: number | null
): Float32Array {
  const result = validateVector(raw, expectedDimensions);
  if (!result.valid) {
    throw new EmbeddingApiError('invalid_vector', result.error);
  }
  return l2Normalize(result.values);
}

export type BaseUrlValidation =
  | { valid: true; normalizedUrl: string; usesInsecureHttp: boolean }
  | { valid: false; error: string };

/**
 * Validates a custom OpenAI-compatible base URL.
 * Prefers HTTPS; allows HTTP only for local/LAN testing with a warning flag.
 */
export function validateCustomBaseUrl(rawUrl: string): BaseUrlValidation {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (trimmed.length === 0) {
    return { valid: false, error: 'Base URL is required for Custom provider.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Enter a valid URL (e.g. https://api.example.com/v1).' };
  }

  if (parsed.protocol === 'https:') {
    return { valid: true, normalizedUrl: trimmed, usesInsecureHttp: false };
  }

  if (parsed.protocol === 'http:') {
    return { valid: true, normalizedUrl: trimmed, usesInsecureHttp: true };
  }

  return {
    valid: false,
    error: 'Base URL must start with https:// (or http:// for local testing).',
  };
}
