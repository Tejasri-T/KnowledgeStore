import { create } from 'zustand';

import {
  cloneFilters,
  createEmptyFilters,
  DEFAULT_SORT_OPTION,
  type ItemFilters,
  type OthersScope,
  type ViewMode,
} from '@/domain/filters';

export type RemovableFilterKind =
  | 'category'
  | 'type'
  | 'keyword'
  | 'dateFrom'
  | 'dateTo'
  | 'dateRange'
  | 'sort';

type LibraryState = {
  /** Active sidebar scope (`null` means All Items). */
  selectedCategoryId: string | null;
  /** Sub-filter when viewing `Others` (`all` includes custom subcategories; `direct` shows only items directly in `Others`). */
  othersScope: OthersScope;
  /** Applied Advanced Filter selections (drafts remain local to `/filters`). */
  filters: ItemFilters;
  /** Current Home screen layout mode (persisted via `preferencesRepository`). */
  viewMode: ViewMode;
  /** Monotonic counter incremented after any DB mutation so screens re-query SQLite. */
  dataVersion: number;

  setSelectedCategory: (categoryId: string | null) => void;
  setOthersScope: (scope: OthersScope) => void;
  applyFilters: (filters: ItemFilters) => void;
  removeFilter: (kind: RemovableFilterKind, id?: string) => void;
  clearFilters: () => void;
  setViewMode: (viewMode: ViewMode) => void;
  bumpDataVersion: () => void;
};

/**
 * Lightweight UI/query coordinator store.
 * SQLite remains the single source of truth for all saved items, categories, types, and keywords.
 */
export const useLibraryStore = create<LibraryState>((set) => ({
  selectedCategoryId: null,
  othersScope: 'all',
  filters: createEmptyFilters(),
  viewMode: 'grid',
  dataVersion: 0,

  setSelectedCategory: (categoryId) =>
    set({
      selectedCategoryId: categoryId,
      othersScope: 'all',
    }),

  setOthersScope: (othersScope) => set({ othersScope }),

  applyFilters: (nextFilters) =>
    set((state) => ({
      filters: cloneFilters(nextFilters),
      // Applied Advanced Filter categories override the active sidebar scope.
      selectedCategoryId:
        nextFilters.categoryIds.length > 0 ? null : state.selectedCategoryId,
    })),

  removeFilter: (kind, id) =>
    set((state) => {
      const next = cloneFilters(state.filters);

      switch (kind) {
        case 'category':
          next.categoryIds = id
            ? next.categoryIds.filter((item) => item !== id)
            : [];
          break;
        case 'type':
          next.typeIds = id ? next.typeIds.filter((item) => item !== id) : [];
          break;
        case 'keyword':
          next.keywordIds = id
            ? next.keywordIds.filter((item) => item !== id)
            : [];
          break;
        case 'dateFrom':
          next.dateFrom = null;
          break;
        case 'dateTo':
          next.dateTo = null;
          break;
        case 'dateRange':
          next.dateFrom = null;
          next.dateTo = null;
          break;
        case 'sort':
          next.sort = DEFAULT_SORT_OPTION;
          break;
      }

      return { filters: next };
    }),

  clearFilters: () => set({ filters: createEmptyFilters() }),

  setViewMode: (viewMode) => set({ viewMode }),

  bumpDataVersion: () =>
    set((state) => ({ dataVersion: state.dataVersion + 1 })),
}));
