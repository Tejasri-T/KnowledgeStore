import {
  normalizeName,
  OTHERS_CATEGORY_ID,
  OTHER_TYPE_ID,
} from '@/domain/models';
import { normalizeOptionalUrl } from '@/utils/url';

export type RepositoryErrorCode =
  | 'NOT_FOUND'
  | 'DUPLICATE_NAME'
  | 'PROTECTED_FALLBACK'
  | 'INVALID_PARENT'
  | 'VALIDATION'
  | 'DATABASE';

/**
 * Typed domain/repository error so screens can show clear, predictable feedback.
 */
export class RepositoryError extends Error {
  readonly code: RepositoryErrorCode;

  constructor(code: RepositoryErrorCode, message: string) {
    super(message);
    this.name = 'RepositoryError';
    this.code = code;
  }
}

export type NameValidationResult =
  | { valid: true; name: string; normalizedName: string }
  | { valid: false; error: string };

function validateClassificationName(
  rawName: string,
  entityLabel: 'Category' | 'Type' | 'Collection'
): NameValidationResult {
  const name = rawName.trim();
  if (name.length === 0) {
    return { valid: false, error: `${entityLabel} name is required.` };
  }

  return {
    valid: true,
    name,
    normalizedName: normalizeName(name),
  };
}

export function validateCategoryName(rawName: string): NameValidationResult {
  return validateClassificationName(rawName, 'Category');
}

export function validateTypeName(rawName: string): NameValidationResult {
  return validateClassificationName(rawName, 'Type');
}

export function validateCollectionName(rawName: string): NameValidationResult {
  return validateClassificationName(rawName, 'Collection');
}

export type NormalizedKeywordInput = {
  name: string;
  normalizedName: string;
};

/**
 * Trims, drops empty entries, and deduplicates keywords case-insensitively
 * while preserving the user's first casing and order.
 */
export function normalizeKeywords(
  rawKeywords: readonly string[]
): NormalizedKeywordInput[] {
  const seen = new Set<string>();
  const normalized: NormalizedKeywordInput[] = [];

  for (const raw of rawKeywords) {
    const name = raw.trim();
    if (name.length === 0) {
      continue;
    }

    const normalizedName = normalizeName(name);
    if (seen.has(normalizedName)) {
      continue;
    }

    seen.add(normalizedName);
    normalized.push({ name, normalizedName });
  }

  return normalized;
}

export type ItemInputDraft = {
  name: string;
  typeId?: string | null;
  categoryId?: string | null;
  description?: string | null;
  url?: string | null;
  keywords?: readonly string[];
};

export type ValidatedItemInput = {
  name: string;
  typeId: string;
  categoryId: string;
  description: string | null;
  url: string | null;
  keywords: NormalizedKeywordInput[];
};

export type ItemFieldErrors = Partial<
  Record<'name' | 'typeId' | 'categoryId', string>
>;

export type ItemValidationResult =
  | { valid: true; data: ValidatedItemInput }
  | { valid: false; errors: ItemFieldErrors };

/**
 * Validates item create/edit input before writing to SQLite.
 */
export function validateItemInput(input: ItemInputDraft): ItemValidationResult {
  const errors: ItemFieldErrors = {};

  const name = input.name.trim();
  if (name.length === 0) {
    errors.name = 'Name is required.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  const rawTypeId = input.typeId?.trim() ?? '';
  const typeId = rawTypeId.length > 0 ? rawTypeId : OTHER_TYPE_ID;

  const rawCategoryId = input.categoryId?.trim() ?? '';
  const categoryId = rawCategoryId.length > 0 ? rawCategoryId : OTHERS_CATEGORY_ID;

  const trimmedDescription = input.description?.trim() ?? '';

  return {
    valid: true,
    data: {
      name,
      typeId,
      categoryId,
      description: trimmedDescription.length > 0 ? trimmedDescription : null,
      url: normalizeOptionalUrl(input.url),
      keywords: normalizeKeywords(input.keywords ?? []),
    },
  };
}
