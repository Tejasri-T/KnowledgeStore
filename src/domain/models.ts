/**
 * Fixed constant IDs for protected fallback classification records.
 * These records cannot be deleted so deleting any other category or type
 * always has a guaranteed reassignment target.
 */
export const OTHERS_CATEGORY_ID = 'cat_others' as const;
export const OTHER_TYPE_ID = 'type_other' as const;

export type Category = {
  id: string;
  name: string;
  normalizedName: string;
  description: string | null;
  parentId: string | null;
  isPredefined: boolean;
  isFallback: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type ItemType = {
  id: string;
  name: string;
  normalizedName: string;
  isPredefined: boolean;
  isFallback: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type Item = {
  id: string;
  name: string;
  typeId: string;
  categoryId: string;
  description: string | null;
  url: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Keyword = {
  id: string;
  name: string;
  normalizedName: string;
};

export type Collection = {
  id: string;
  name: string;
  normalizedName: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CollectionItem = {
  id: string;
  collectionId: string;
  itemId: string;
  addedAt: string;
};

export type ItemImage = {
  id: string;
  itemId: string;
  /**
   * Relative path under app document storage on native (e.g. `item-images/<itemId>/<id>.jpg`)
   * so stored references survive iOS sandbox container UUID changes. On web, stores the URI directly.
   */
  filePath: string;
  mimeType: string | null;
  width: number | null;
  height: number | null;
  sortOrder: number;
  createdAt: string;
};

export type ItemWithDetails = Item & {
  typeName: string;
  categoryName: string;
  categoryParentId: string | null;
  keywords: Keyword[];
};

export type PreferenceKey =
  | 'theme'
  | 'view_mode'
  | 'vector_search_enabled'
  | 'vector_search_consent_accepted'
  | 'search_mode'
  | 'embedding_provider'
  | 'embedding_model_id'
  | 'embedding_dimensions'
  | 'embedding_custom_base_url'
  | 'embedding_custom_threshold_preset';

export type PreferenceRecord = {
  key: PreferenceKey | (string & {});
  value: string;
};

/**
 * Normalizes a classification or keyword name for case-insensitive uniqueness checks.
 */
export function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}
