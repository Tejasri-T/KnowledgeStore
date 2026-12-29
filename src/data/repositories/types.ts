import type { ItemQueryParams, ViewMode } from '@/domain/filters';
import type {
  Category,
  ItemType,
  ItemWithDetails,
  Keyword,
  PreferenceKey,
} from '@/domain/models';
import type { ItemInputDraft } from '@/domain/validation';
import type { ThemePreference } from '@/store/preferences-store';

export const EXPORT_SCHEMA_VERSION = 1 as const;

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

export type ExportPayload = {
  schemaVersion: typeof EXPORT_SCHEMA_VERSION;
  exportedAt: string;
  categories: Category[];
  types: ItemType[];
  items: ExportItemRecord[];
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
  create(input: ItemInputDraft): Promise<ItemWithDetails>;
  update(id: string, input: ItemInputDraft): Promise<ItemWithDetails>;
  delete(id: string): Promise<boolean>;
  query(params?: ItemQueryParams): Promise<ItemWithDetails[]>;
  listKeywords(): Promise<Keyword[]>;
  countAll(): Promise<number>;
}

export interface PreferencesRepository {
  get(key: PreferenceKey | string): Promise<string | null>;
  set(key: PreferenceKey | string, value: string): Promise<void>;
  getAll(): Promise<Record<string, string>>;
  getThemePreference(): Promise<ThemePreference>;
  setThemePreference(value: ThemePreference): Promise<void>;
  getViewMode(): Promise<ViewMode>;
  setViewMode(value: ViewMode): Promise<void>;
}

export interface ExportRepository {
  buildBackupPayload(): Promise<ExportPayload>;
}

export type Repositories = {
  categories: CategoryRepository;
  types: TypeRepository;
  items: ItemRepository;
  preferences: PreferencesRepository;
  exportData: ExportRepository;
};
