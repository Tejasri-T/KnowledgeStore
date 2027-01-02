import { buildEmbeddingModelKey } from '@/utils/hash';
import {
  BATCH_TIMEOUT_MS,
  EmbeddingApiError,
  QUERY_TIMEOUT_MS,
  type EmbeddingApiAdapter,
} from '../types';
import {
  classifyHttpError,
  fetchWithTimeout,
  validateAndNormalizeApiVector,
  validateCustomBaseUrl,
} from './shared';

const OPENAI_DEFAULT_BASE_URL = 'https://api.openai.com/v1';

type OpenAIEmbeddingDatum = {
  index?: number;
  embedding?: unknown;
};

type OpenAIEmbeddingResponse = {
  data?: OpenAIEmbeddingDatum[];
};

export function createOpenAIEmbeddingAdapter(params: {
  provider: 'openai' | 'custom';
  modelId: string;
  dimensions: number | null;
  apiKey: string | null;
  customBaseUrl?: string;
}): EmbeddingApiAdapter {
  const isCustom = params.provider === 'custom';
  const providerLabel = isCustom ? 'Custom endpoint' : 'OpenAI';
  const modelId =
    params.modelId.trim() || (isCustom ? '' : 'text-embedding-3-small');
  const expectedDimensions = params.dimensions;
  const apiKey = params.apiKey?.trim() ?? '';

  let baseUrl = OPENAI_DEFAULT_BASE_URL;
  if (isCustom) {
    const validated = validateCustomBaseUrl(params.customBaseUrl ?? '');
    if (validated.valid) {
      baseUrl = validated.normalizedUrl;
    } else {
      baseUrl = '';
    }
  }

  const endpoint = `${baseUrl}/embeddings`;
  const modelKey = buildEmbeddingModelKey({
    provider: params.provider,
    modelId,
    dimensions: expectedDimensions,
    customBaseUrl: isCustom ? baseUrl : null,
  });

  function assertConfigured(): void {
    if (modelId.length === 0) {
      throw new EmbeddingApiError(
        'bad_request',
        `Model ID is required for ${providerLabel}.`
      );
    }
    if (isCustom) {
      const validated = validateCustomBaseUrl(params.customBaseUrl ?? '');
      if (!validated.valid) {
        throw new EmbeddingApiError('bad_request', validated.error);
      }
    } else if (apiKey.length === 0) {
      throw new EmbeddingApiError(
        'auth',
        'OpenAI API key is missing. Add it in Settings.'
      );
    }
  }

  async function requestEmbeddings(
    inputs: readonly string[],
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<Float32Array[]> {
    assertConfigured();

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey.length > 0) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const body: Record<string, unknown> = {
      model: modelId,
      input: inputs.length === 1 ? inputs[0] : inputs,
    };

    if (expectedDimensions !== null && expectedDimensions > 0) {
      body.dimensions = expectedDimensions;
    }

    const response = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      },
      timeoutMs,
      signal
    );

    if (!response.ok) {
      const rawText = await response.text().catch(() => '');
      throw classifyHttpError(
        response.status,
        response.headers.get('retry-after'),
        rawText,
        providerLabel
      );
    }

    let data: OpenAIEmbeddingResponse;
    try {
      data = (await response.json()) as OpenAIEmbeddingResponse;
    } catch {
      throw new EmbeddingApiError(
        'invalid_vector',
        `${providerLabel} returned an unreadable JSON response.`
      );
    }

    if (!Array.isArray(data.data) || data.data.length !== inputs.length) {
      throw new EmbeddingApiError(
        'invalid_vector',
        `${providerLabel} returned ${Array.isArray(data.data) ? data.data.length : 0} embeddings for ${inputs.length} inputs.`
      );
    }

    const ordered = [...data.data].sort(
      (a, b) => (a.index ?? 0) - (b.index ?? 0)
    );

    let lockedDimensions = expectedDimensions;
    return ordered.map((item) => {
      const normalized = validateAndNormalizeApiVector(
        item?.embedding,
        lockedDimensions
      );
      if (lockedDimensions === null) {
        lockedDimensions = normalized.length;
      }
      return normalized;
    });
  }

  return {
    provider: params.provider,
    modelKey,
    expectedDimensions,
    async embedDocuments(texts, signal) {
      if (texts.length === 0) {
        return [];
      }
      return requestEmbeddings(texts, BATCH_TIMEOUT_MS, signal);
    },
    async embedQuery(text, signal) {
      const [vector] = await requestEmbeddings([text], QUERY_TIMEOUT_MS, signal);
      return vector;
    },
    async testConnection(signal) {
      const [vector] = await requestEmbeddings(
        ['KnowledgeStore connection test'],
        QUERY_TIMEOUT_MS,
        signal
      );
      return { dimensions: vector.length };
    },
  };
}
