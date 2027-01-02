import { validateDateRange, type DateRangeValidationResult } from '@/utils/date';

export type SortOption = 'newest' | 'oldest' | 'alphabetical';
export type ViewMode = 'grid' | 'list';
export type OthersScope = 'all' | 'direct';

export type ItemFilters = {
  categoryIds: string[];
  typeIds: string[];
  keywordIds: string[];
  dateFrom: string | null; // YYYY-MM-DD in local timezone
  dateTo: string | null; // YYYY-MM-DD in local timezone
  sort: SortOption;
};

export type ItemQueryParams = {
  search?: string;
  /** When provided, restricts results to items belonging to this collection; category filters narrow within it. */
  collectionId?: string | null;
  sidebarCategoryId?: string | null;
  /** When `true` and `sidebarCategoryId` is `cat_others` (with no filter override), includes custom subcategories nested under Others. */
  includeSubcategories?: boolean;
  filters?: ItemFilters;
};

export const DEFAULT_SORT_OPTION: SortOption = 'newest';

export function createEmptyFilters(): ItemFilters {
  return {
    categoryIds: [],
    typeIds: [],
    keywordIds: [],
    dateFrom: null,
    dateTo: null,
    sort: DEFAULT_SORT_OPTION,
  };
}

export const DEFAULT_ITEM_FILTERS: Readonly<ItemFilters> = Object.freeze({
  categoryIds: [],
  typeIds: [],
  keywordIds: [],
  dateFrom: null,
  dateTo: null,
  sort: DEFAULT_SORT_OPTION,
});

/**
 * Resolves the effective category filter IDs.
 * Per confirmed spec, any explicit Advanced Filter category selection overrides
 * the active sidebar category scope instead of intersecting to zero results.
 */
export function resolveEffectiveCategoryIds(
  sidebarCategoryId: string | null | undefined,
  filterCategoryIds: readonly string[]
): string[] | null {
  if (filterCategoryIds.length > 0) {
    return [...new Set(filterCategoryIds)];
  }

  if (sidebarCategoryId) {
    return [sidebarCategoryId];
  }

  return null;
}

/**
 * Counts individual active filter criteria (including non-default sort).
 */
export function countActiveFilters(filters: ItemFilters): number {
  let count =
    filters.categoryIds.length +
    filters.typeIds.length +
    filters.keywordIds.length;

  if (filters.dateFrom !== null || filters.dateTo !== null) {
    count += 1;
  }

  if (filters.sort !== DEFAULT_SORT_OPTION) {
    count += 1;
  }

  return count;
}

export function hasActiveFilters(filters: ItemFilters): boolean {
  return countActiveFilters(filters) > 0;
}

export function validateItemFilters(filters: ItemFilters): DateRangeValidationResult {
  return validateDateRange(filters.dateFrom, filters.dateTo);
}

export function cloneFilters(filters: ItemFilters): ItemFilters {
  return {
    categoryIds: [...filters.categoryIds],
    typeIds: [...filters.typeIds],
    keywordIds: [...filters.keywordIds],
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    sort: filters.sort,
  };
}
