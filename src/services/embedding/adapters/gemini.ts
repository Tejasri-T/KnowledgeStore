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
} from './shared';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const FALLBACK_CONCURRENCY = 3;

type GeminiEmbeddingObject = {
  values?: unknown;
};

type GeminiEmbedResponse = {
  embedding?: GeminiEmbeddingObject;
};

type GeminiBatchEmbedResponse = {
  embeddings?: GeminiEmbeddingObject[];
};

function isGeminiV1LegacyTaskTypeModel(modelId: string): boolean {
  return modelId.includes('001') || modelId.startsWith('text-embedding-');
}

function formatGeminiQueryText(modelId: string, query: string): string {
  if (isGeminiV1LegacyTaskTypeModel(modelId)) {
    return query;
  }
  // gemini-embedding-2 replaces taskType with inline prompt instructions.
  return `task: search result | query: ${query}`;
}

export function createGeminiEmbeddingAdapter(params: {
  modelId: string;
  dimensions: number | null;
  apiKey: string;
}): EmbeddingApiAdapter {
  const modelId = params.modelId.trim() || 'gemini-embedding-2';
  const expectedDimensions = params.dimensions;
  const apiKey = params.apiKey.trim();
  const modelResource = modelId.startsWith('models/') ? modelId : `models/${modelId}`;
  const modelKey = buildEmbeddingModelKey({
    provider: 'gemini',
    modelId: modelResource.replace(/^models\//, ''),
    dimensions: expectedDimensions,
  });
  const usesLegacyTaskType = isGeminiV1LegacyTaskTypeModel(modelId);

  function buildHeaders(): HeadersInit {
    return {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    };
  }

  function ensureApiKey(): void {
    if (apiKey.length === 0) {
      throw new EmbeddingApiError(
        'auth',
        'Google Gemini API key is missing. Add it in Settings.'
      );
    }
  }

  async function embedSingle(
    text: string,
    kind: 'document' | 'query',
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<Float32Array> {
    ensureApiKey();

    const body: Record<string, unknown> = {
      model: modelResource,
      content: {
        parts: [
          {
            text:
              kind === 'query' ? formatGeminiQueryText(modelId, text) : text,
          },
        ],
      },
    };

    if (expectedDimensions !== null && expectedDimensions > 0) {
      body.outputDimensionality = expectedDimensions;
    }

    if (usesLegacyTaskType) {
      body.taskType =
        kind === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT';
    }

    const response = await fetchWithTimeout(
      `${GEMINI_BASE_URL}/${modelResource}:embedContent`,
      {
        method: 'POST',
        headers: buildHeaders(),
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
        'Google Gemini'
      );
    }

    let data: GeminiEmbedResponse;
    try {
      data = (await response.json()) as GeminiEmbedResponse;
    } catch {
      throw new EmbeddingApiError(
        'invalid_vector',
        'Google Gemini returned an unreadable JSON response.'
      );
    }

    return validateAndNormalizeApiVector(
      data.embedding?.values,
      expectedDimensions
    );
  }

  async function embedDocumentsParallel(
    texts: readonly string[],
    signal?: AbortSignal
  ): Promise<Float32Array[]> {
    const results: Float32Array[] = new Array(texts.length);
    let cursor = 0;

    async function worker(): Promise<void> {
      while (cursor < texts.length) {
        const index = cursor++;
        results[index] = await embedSingle(
          texts[index],
          'document',
          BATCH_TIMEOUT_MS,
          signal
        );
      }
    }

    const workerCount = Math.min(FALLBACK_CONCURRENCY, texts.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results;
  }

  async function embedDocuments(
    texts: readonly string[],
    signal?: AbortSignal
  ): Promise<Float32Array[]> {
    if (texts.length === 0) {
      return [];
    }
    if (texts.length === 1) {
      return [await embedSingle(texts[0], 'document', BATCH_TIMEOUT_MS, signal)];
    }

    ensureApiKey();

    const requests = texts.map((text) => {
      const entry: Record<string, unknown> = {
        model: modelResource,
        content: {
          parts: [{ text }],
        },
      };
      if (expectedDimensions !== null && expectedDimensions > 0) {
        entry.outputDimensionality = expectedDimensions;
      }
      if (usesLegacyTaskType) {
        entry.taskType = 'RETRIEVAL_DOCUMENT';
      }
      return entry;
    });

    const response = await fetchWithTimeout(
      `${GEMINI_BASE_URL}/${modelResource}:batchEmbedContents`,
      {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({ requests }),
      },
      BATCH_TIMEOUT_MS,
      signal
    );

    if (!response.ok) {
      const rawText = await response.text().catch(() => '');
      const error = classifyHttpError(
        response.status,
        response.headers.get('retry-after'),
        rawText,
        'Google Gemini'
      );

      // Graceful fallback if batchEmbedContents rejects multi-input config for a model variant.
      if (error.kind === 'bad_request' && error.statusCode === 400) {
        return embedDocumentsParallel(texts, signal);
      }
      throw error;
    }

    let data: GeminiBatchEmbedResponse;
    try {
      data = (await response.json()) as GeminiBatchEmbedResponse;
    } catch {
      throw new EmbeddingApiError(
        'invalid_vector',
        'Google Gemini returned an unreadable batch response.'
      );
    }

    if (
      !Array.isArray(data.embeddings) ||
      data.embeddings.length !== texts.length
    ) {
      // Fallback to individual per-item requests rather than silently misaligning vectors.
      return embedDocumentsParallel(texts, signal);
    }

    return data.embeddings.map((entry) =>
      validateAndNormalizeApiVector(entry?.values, expectedDimensions)
    );
  }

  return {
    provider: 'gemini',
    modelKey,
    expectedDimensions,
    embedDocuments,
    embedQuery(text, signal) {
      return embedSingle(text, 'query', QUERY_TIMEOUT_MS, signal);
    },
    async testConnection(signal) {
      const vector = await embedSingle(
        'KnowledgeStore connection test',
        'query',
        QUERY_TIMEOUT_MS,
        signal
      );
      return { dimensions: vector.length };
    },
  };
}
