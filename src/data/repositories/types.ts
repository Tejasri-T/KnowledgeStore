import type { ItemQueryParams, ViewMode } from '@/domain/filters';
import type {
  Category,
  Collection,
  CollectionItem,
  ItemImage,
  ItemType,
  ItemWithDetails,
  Keyword,
  PreferenceKey,
} from '@/domain/models';
import type { ItemInputDraft } from '@/domain/validation';
import type { ThemePreference } from '@/store/preferences-store';
import type { CustomThresholdPreset } from '@/utils/vector';

export type SearchMode = 'normal' | 'vector';
export type EmbeddingProviderId = 'gemini' | 'openai' | 'custom';
export type EmbeddingStatus = 'pending' | 'ready' | 'failed';

export type EmbeddingProviderConfig = {
  provider: EmbeddingProviderId;
  modelId: string;
  /** Output dimensions, or `null` for Custom endpoints using model default (`auto`). */
  dimensions: number | null;
  customBaseUrl: string;
  customThresholdPreset: CustomThresholdPreset;
};

export type VectorSearchPreferences = {
  enabled: boolean;
  consentAccepted: boolean;
  searchMode: SearchMode;
  providerConfig: EmbeddingProviderConfig;
};

export type EmbeddingRecord = {
  itemId: string;
  modelKey: string;
  dimensions: number;
  contentHash: string;
  vector: Uint8Array | null;
  status: EmbeddingStatus;
  retryCount: number;
  lastError: string | null;
  nextRetryAt: string | null;
  updatedAt: string;
};

export type EmbeddingCandidateItem = {
  id: string;
  name: string;
  description: string | null;
  keywords: string[];
  existingStatus: EmbeddingStatus | null;
  existingModelKey: string | null;
  existingContentHash: string | null;
  retryCount: number;
  nextRetryAt: string | null;
};

export type EmbeddingStatusCounts = {
  totalItems: number;
  indexedActive: number;
  pendingActive: number;
  failedActive: number;
  unindexed: number;
  contentChanged: number;
  modelChanged: number;
  estimatedDeltaTokens: number;
};

export type ReadyVectorRow = {
  itemId: string;
  modelKey: string;
  dimensions: number;
  vector: Uint8Array;
};

/**
 * Versioned JSON backup schema (export-only; JSON import/restore is deferred).
 */
export const EXPORT_SCHEMA_VERSION = 2 as const;

export type RepositoryDependencies = {
  generateId?: () => string;
  now?: () => string;
};

export type CategoryWithCount = Category & {
  itemCount: number;
};

export type TypeWithCount = ItemType & {
  itemCount: number;
};

export type CollectionWithCount = Collection & {
  itemCount: number;
};

export type CollectionMembership = Collection & {
  membershipId: string;
  addedAt: string;
};

export type CreateCollectionInput = {
  name: string;
  description?: string | null;
};

export type UpdateCollectionInput = {
  name: string;
  description?: string | null;
};

export type DeleteCollectionResult = {
  deletedId: string;
  removedMembershipCount: number;
};

export type AddCollectionItemResult = {
  added: boolean;
  membershipId: string | null;
};

export type AddCollectionItemsResult = {
  addedCount: number;
};

export type CreateItemImageInput = {
  id?: string;
  filePath: string;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
};

export type CreateCategoryInput = {
  name: string;
  description?: string | null;
  /** Defaults to `cat_others` so custom categories nest under `Others`. */
  parentId?: string | null;
};

export type CreateTypeInput = {
  name: string;
};

export type DeleteClassificationResult = {
  deletedId: string;
  reassignedItemCount: number;
  fallbackId: string;
};

export type ExportItemRecord = {
  id: string;
  name: string;
  typeId: string;
  categoryId: string;
  description: string | null;
  url: string | null;
  keywords: string[];
  createdAt: string;
  updatedAt: string;
};

/**
 * Export-only JSON backup payload (schema v2 adds collections and collectionItems
 * using the same camelCase field convention as categories, types, and items).
 */
export type ExportPayload = {
  schemaVersion: typeof EXPORT_SCHEMA_VERSION;
  exportedAt: string;
  categories: Category[];
  types: ItemType[];
  items: ExportItemRecord[];
  collections: Collection[];
  collectionItems: CollectionItem[];
  preferences: Record<string, string>;
};

export interface CategoryRepository {
  list(): Promise<Category[]>;
  listWithCounts(): Promise<CategoryWithCount[]>;
  getById(id: string): Promise<Category | null>;
  countItems(id: string): Promise<number>;
  create(input: CreateCategoryInput): Promise<Category>;
  rename(id: string, name: string, description?: string | null): Promise<Category>;
  delete(id: string): Promise<DeleteClassificationResult>;
}

export interface TypeRepository {
  list(): Promise<ItemType[]>;
  listWithCounts(): Promise<TypeWithCount[]>;
  getById(id: string): Promise<ItemType | null>;
  countItems(id: string): Promise<number>;
  create(input: CreateTypeInput): Promise<ItemType>;
  rename(id: string, name: string): Promise<ItemType>;
  delete(id: string): Promise<DeleteClassificationResult>;
}

export interface ItemRepository {
  getById(id: string): Promise<ItemWithDetails | null>;
  getByIds(ids: readonly string[]): Promise<ItemWithDetails[]>;
  create(input: ItemInputDraft): Promise<ItemWithDetails>;
  update(id: string, input: ItemInputDraft): Promise<ItemWithDetails>;
  delete(id: string): Promise<boolean>;
  query(params?: ItemQueryParams): Promise<ItemWithDetails[]>;
  /** Strictly structured filters (no FTS5 MATCH) for Vector Search candidate pre-filtering. */
  queryCandidateIds(params?: Omit<ItemQueryParams, 'search'>): Promise<string[]>;
  listKeywords(): Promise<Keyword[]>;
  countAll(): Promise<number>;
}

export interface EmbeddingRepository {
  getByItemId(itemId: string): Promise<EmbeddingRecord | null>;
  markPending(params: {
    itemId: string;
    modelKey: string;
    dimensions: number;
    contentHash: string;
  }): Promise<void>;
  saveReadyVector(params: {
    itemId: string;
    modelKey: string;
    dimensions: number;
    contentHash: string;
    vector: Uint8Array;
  }): Promise<void>;
  markRetryableFailure(params: {
    itemId: string;
    modelKey: string;
    dimensions: number;
    contentHash: string;
    retryCount: number;
    lastError: string;
    nextRetryAt: string;
  }): Promise<void>;
  markFailed(params: {
    itemId: string;
    modelKey: string;
    dimensions: number;
    contentHash: string;
    retryCount: number;
    lastError: string;
  }): Promise<void>;
  /**
   * Lists items eligible for embedding (unindexed, model-changed, content-changed,
   * pending, or retry-eligible) using the active `modelKey`.
   */
  listEligibleCandidates(params: {
    modelKey: string;
    nowIso: string;
    limit: number;
  }): Promise<EmbeddingCandidateItem[]>;
  /**
   * Computes delta counts comparing all items against the active `modelKey`.
   */
  getDeltaBreakdown(modelKey: string): Promise<EmbeddingStatusCounts>;
  /**
   * Strictly loads `status = 'ready'` rows matching the active `(modelKey, dimensions)`.
   */
  listReadyVectorsPage(params: {
    modelKey: string;
    dimensions: number;
    limit: number;
    offset: number;
  }): Promise<ReadyVectorRow[]>;
  /**
   * Returns a single item's canonical embedding input fields for race-condition re-checks.
   */
  getItemEmbeddingFields(
    itemId: string
  ): Promise<{ name: string; description: string | null; keywords: string[] } | null>;
  /**
   * Resets all failed rows (matching or non-matching) back to pending so the user can retry.
   */
  retryFailed(modelKey?: string): Promise<number>;
  /**
   * Deletes all rows in `item_embeddings` (used for Delete all local embeddings / Rebuild).
   */
  deleteAll(): Promise<number>;
}

export interface ItemImageRepository {
  listForItem(itemId: string): Promise<ItemImage[]>;
  addMany(
    itemId: string,
    images: readonly CreateItemImageInput[]
  ): Promise<ItemImage[]>;
  delete(id: string): Promise<ItemImage | null>;
}

export interface CollectionRepository {
  list(): Promise<Collection[]>;
  listWithCounts(): Promise<CollectionWithCount[]>;
  getById(id: string): Promise<CollectionWithCount | null>;
  create(input: CreateCollectionInput): Promise<Collection>;
  update(id: string, input: UpdateCollectionInput): Promise<Collection>;
  delete(id: string): Promise<DeleteCollectionResult>;
  listForItem(itemId: string): Promise<CollectionMembership[]>;
  countForItem(itemId: string): Promise<number>;
  listItemIds(collectionId: string): Promise<string[]>;
  listAllMemberships(): Promise<CollectionItem[]>;
  addItem(collectionId: string, itemId: string): Promise<AddCollectionItemResult>;
  addItems(
    collectionId: string,
    itemIds: readonly string[]
  ): Promise<AddCollectionItemsResult>;
  removeItem(collectionId: string, itemId: string): Promise<boolean>;
  setItemCollections(
    itemId: string,
    collectionIds: readonly string[]
  ): Promise<void>;
}

export interface PreferencesRepository {
  get(key: PreferenceKey | string): Promise<string | null>;
  set(key: PreferenceKey | string, value: string): Promise<void>;
  getAll(): Promise<Record<string, string>>;
  getThemePreference(): Promise<ThemePreference>;
  setThemePreference(value: ThemePreference): Promise<void>;
  getViewMode(): Promise<ViewMode>;
  setViewMode(value: ViewMode): Promise<void>;
  getVectorSearchPreferences(): Promise<VectorSearchPreferences>;
  setVectorSearchPreferences(
    patch: Partial<Omit<VectorSearchPreferences, 'providerConfig'>> & {
      providerConfig?: Partial<EmbeddingProviderConfig>;
    }
  ): Promise<void>;
}

export interface ExportRepository {
  buildBackupPayload(): Promise<ExportPayload>;
}

export type Repositories = {
  categories: CategoryRepository;
  types: TypeRepository;
  items: ItemRepository;
  itemImages: ItemImageRepository;
  collections: CollectionRepository;
  embeddings: EmbeddingRepository;
  preferences: PreferencesRepository;
  exportData: ExportRepository;
};
