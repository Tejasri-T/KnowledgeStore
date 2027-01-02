export type VectorValidationResult =
  | { valid: true; values: Float32Array }
  | { valid: false; error: string };

export type CustomThresholdPreset = 'strict' | 'balanced' | 'broad';

export const CUSTOM_THRESHOLD_VALUES: Record<CustomThresholdPreset, number> = {
  strict: 0.48,
  balanced: 0.36,
  broad: 0.26,
};

/**
 * Validates that an API-returned embedding is a non-empty array of finite numbers
 * matching the expected dimension count when specified.
 */
export function validateVector(
  raw: unknown,
  expectedDimensions?: number | null
): VectorValidationResult {
  if (!Array.isArray(raw) && !(raw instanceof Float32Array)) {
    return { valid: false, error: 'Embedding response is not a numeric vector.' };
  }

  if (raw.length === 0) {
    return { valid: false, error: 'Embedding vector is empty.' };
  }

  if (
    expectedDimensions !== undefined &&
    expectedDimensions !== null &&
    raw.length !== expectedDimensions
  ) {
    return {
      valid: false,
      error: `Expected ${expectedDimensions} dimensions, received ${raw.length}.`,
    };
  }

  const values = new Float32Array(raw.length);
  let normSq = 0;

  for (let i = 0; i < raw.length; i++) {
    const num = raw[i];
    if (typeof num !== 'number' || !Number.isFinite(num)) {
      return {
        valid: false,
        error: `Embedding contains an invalid non-finite value at index ${i}.`,
      };
    }
    values[i] = num;
    normSq += num * num;
  }

  if (normSq === 0 || !Number.isFinite(normSq)) {
    return {
      valid: false,
      error: 'Embedding vector has zero or non-finite magnitude.',
    };
  }

  return { valid: true, values };
}

/**
 * Returns an L2-normalized copy of a vector so cosine similarity reduces to dot product.
 */
export function l2Normalize(vector: Float32Array): Float32Array {
  let normSq = 0;
  for (let i = 0; i < vector.length; i++) {
    normSq += vector[i] * vector[i];
  }

  if (normSq === 0 || !Number.isFinite(normSq)) {
    throw new Error('Cannot L2-normalize a zero or non-finite vector.');
  }

  const invNorm = 1 / Math.sqrt(normSq);
  const normalized = new Float32Array(vector.length);
  for (let i = 0; i < vector.length; i++) {
    normalized[i] = vector[i] * invNorm;
  }
  return normalized;
}

/**
 * Encodes a Float32 vector into explicit little-endian bytes for deterministic SQLite BLOB storage.
 */
export function float32ToBytes(vector: ArrayLike<number>): Uint8Array {
  const bytes = new Uint8Array(vector.length * 4);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < vector.length; i++) {
    view.setFloat32(i * 4, vector[i], true);
  }
  return bytes;
}

/**
 * Decodes little-endian SQLite BLOB bytes into a Float32Array.
 */
export function bytesToFloat32(
  bytes: Uint8Array,
  expectedDimensions?: number
): Float32Array {
  if (bytes.byteLength === 0 || bytes.byteLength % 4 !== 0) {
    throw new Error('Invalid embedding BLOB byte length.');
  }

  const length = bytes.byteLength / 4;
  if (expectedDimensions !== undefined && length !== expectedDimensions) {
    throw new Error(
      `Embedding BLOB dimension mismatch: expected ${expectedDimensions}, got ${length}.`
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const values = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    values[i] = view.getFloat32(i * 4, true);
  }
  return values;
}

/**
 * Computes the dot product of two equal-length Float32 vectors.
 * When both vectors are L2-normalized, this equals cosine similarity in [-1, 1].
 */
export function dotProduct(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) {
    throw new Error(
      `Vector dimension mismatch during dot product: ${a.length} vs ${b.length}.`
    );
  }

  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

/**
 * Resolves the calibrated minimum similarity threshold for the active provider configuration.
 */
export function resolveMinSimilarityThreshold(params: {
  provider: 'gemini' | 'openai' | 'custom';
  modelId: string;
  dimensions: number | null;
  customThresholdPreset?: CustomThresholdPreset;
}): number {
  if (params.provider === 'custom') {
    return CUSTOM_THRESHOLD_VALUES[params.customThresholdPreset ?? 'balanced'];
  }

  if (params.provider === 'gemini') {
    // Gemini embedding models (especially gemini-embedding-2) tend to have slightly higher baseline cosine scores.
    return params.modelId.includes('001') ? 0.50 : 0.44;
  }

  // OpenAI text-embedding-3-* models typically cluster unrelated queries below ~0.30.
  return params.modelId.includes('large') ? 0.34 : 0.32;
}
