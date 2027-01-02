import type {
  EmbeddingProviderConfig,
  EmbeddingProviderId,
} from '@/data/repositories/types';
import {
  DEFAULT_GEMINI_DIMENSIONS,
  DEFAULT_GEMINI_MODEL_ID,
  DEFAULT_OPENAI_DIMENSIONS,
  DEFAULT_OPENAI_MODEL_ID,
} from '@/data/repositories/preferences-repository';
import type { EmbeddingApiAdapter, EmbeddingProviderPreset } from '../types';
import { createGeminiEmbeddingAdapter } from './gemini';
import { createOpenAIEmbeddingAdapter } from './openai';

export const EMBEDDING_PROVIDER_PRESETS: Record<
  EmbeddingProviderId,
  EmbeddingProviderPreset
> = {
  gemini: {
    id: 'gemini',
    label: 'Gemini',
    defaultModelId: DEFAULT_GEMINI_MODEL_ID,
    defaultDimensions: DEFAULT_GEMINI_DIMENSIONS,
    selectableDimensions: [768, 1536, 3072],
    pricePerMillionTokensUsd: 0.2,
    batchSize: 20,
    requiresApiKey: true,
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    defaultModelId: DEFAULT_OPENAI_MODEL_ID,
    defaultDimensions: DEFAULT_OPENAI_DIMENSIONS,
    selectableDimensions: [512, 768, 1536],
    pricePerMillionTokensUsd: 0.02,
    batchSize: 32,
    requiresApiKey: true,
  },
  custom: {
    id: 'custom',
    label: 'Custom',
    defaultModelId: '',
    defaultDimensions: null,
    selectableDimensions: [],
    pricePerMillionTokensUsd: null,
    batchSize: 16,
    requiresApiKey: false,
  },
};

export function createEmbeddingApiAdapter(
  config: EmbeddingProviderConfig,
  apiKey: string | null
): EmbeddingApiAdapter {
  if (config.provider === 'gemini') {
    return createGeminiEmbeddingAdapter({
      modelId: config.modelId,
      dimensions: config.dimensions,
      apiKey: apiKey ?? '',
    });
  }

  return createOpenAIEmbeddingAdapter({
    provider: config.provider,
    modelId: config.modelId,
    dimensions: config.dimensions,
    apiKey,
    customBaseUrl: config.customBaseUrl,
  });
}

export function estimateDeltaCostUsd(
  provider: EmbeddingProviderId,
  modelId: string,
  estimatedTokens: number
): number | null {
  if (estimatedTokens <= 0) {
    return 0;
  }
  if (provider === 'custom') {
    return null;
  }
  let pricePerMillion = EMBEDDING_PROVIDER_PRESETS[provider].pricePerMillionTokensUsd ?? 0;
  if (provider === 'gemini' && modelId.includes('001')) {
    pricePerMillion = 0.15;
  } else if (provider === 'openai' && modelId.includes('large')) {
    pricePerMillion = 0.13;
  }
  return (estimatedTokens / 1_000_000) * pricePerMillion;
}

export { validateCustomBaseUrl } from './shared';
