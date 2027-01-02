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
  /** Sidebar category saved when temporarily overridden by an Advanced Filter category selection. */
  overriddenCategoryId: string | null;
  /** `othersScope` saved alongside `overriddenCategoryId`. */
  overriddenOthersScope: OthersScope;
  /** Applied Advanced Filter selections (drafts remain local to `/filters`). */
  filters: ItemFilters;
  /** Isolated Advanced Filter selections keyed by `collectionId`. */
  collectionFiltersById: Record<string, ItemFilters>;
  /** Current Home screen layout mode (persisted via `preferencesRepository`). */
  viewMode: ViewMode;
  /** Monotonic counter incremented after any DB mutation so screens re-query SQLite. */
  dataVersion: number;

  setSelectedCategory: (categoryId: string | null) => void;
  setOthersScope: (scope: OthersScope) => void;
  applyFilters: (filters: ItemFilters) => void;
  removeFilter: (kind: RemovableFilterKind, id?: string) => void;
  clearFilters: () => void;
  applyCollectionFilters: (collectionId: string, filters: ItemFilters) => void;
  removeCollectionFilter: (
    collectionId: string,
    kind: RemovableFilterKind,
    id?: string
  ) => void;
  clearCollectionFilters: (collectionId: string) => void;
  deleteCollectionFilters: (collectionId: string) => void;
  pruneFilterEntityId: (
    kind: 'category' | 'type' | 'keyword',
    id: string
  ) => void;
  setViewMode: (viewMode: ViewMode) => void;
  bumpDataVersion: () => void;
};

function removeFilterFrom(
  current: ItemFilters,
  kind: RemovableFilterKind,
  id?: string
): ItemFilters {
  const next = cloneFilters(current);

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

  return next;
}

/**
 * Lightweight UI/query coordinator store.
 * SQLite remains the single source of truth for all saved items, categories, types, and keywords.
 */
export const useLibraryStore = create<LibraryState>((set) => ({
  selectedCategoryId: null,
  othersScope: 'all',
  overriddenCategoryId: null,
  overriddenOthersScope: 'all',
  filters: createEmptyFilters(),
  collectionFiltersById: {},
  viewMode: 'grid',
  dataVersion: 0,

  setSelectedCategory: (categoryId) =>
    set({
      selectedCategoryId: categoryId,
      othersScope: 'all',
      overriddenCategoryId: null,
      overriddenOthersScope: 'all',
    }),

  setOthersScope: (othersScope) => set({ othersScope }),

  applyFilters: (nextFilters) =>
    set((state) => {
      if (nextFilters.categoryIds.length > 0) {
        return {
          filters: cloneFilters(nextFilters),
          // Applied Advanced Filter categories temporarily override the active sidebar scope.
          overriddenCategoryId:
            state.overriddenCategoryId ?? state.selectedCategoryId,
          overriddenOthersScope:
            state.overriddenCategoryId !== null
              ? state.overriddenOthersScope
              : state.othersScope,
          selectedCategoryId: null,
        };
      }

      if (state.overriddenCategoryId !== null) {
        return {
          filters: cloneFilters(nextFilters),
          selectedCategoryId: state.overriddenCategoryId,
          othersScope: state.overriddenOthersScope,
          overriddenCategoryId: null,
          overriddenOthersScope: 'all',
        };
      }

      return { filters: cloneFilters(nextFilters) };
    }),

  removeFilter: (kind, id) =>
    set((state) => {
      const next = removeFilterFrom(state.filters, kind, id);

      if (
        kind === 'category' &&
        next.categoryIds.length === 0 &&
        state.overriddenCategoryId !== null
      ) {
        return {
          filters: next,
          selectedCategoryId: state.overriddenCategoryId,
          othersScope: state.overriddenOthersScope,
          overriddenCategoryId: null,
          overriddenOthersScope: 'all',
        };
      }

      return { filters: next };
    }),

  clearFilters: () =>
    set((state) =>
      state.overriddenCategoryId !== null
        ? {
            filters: createEmptyFilters(),
            selectedCategoryId: state.overriddenCategoryId,
            othersScope: state.overriddenOthersScope,
            overriddenCategoryId: null,
            overriddenOthersScope: 'all',
          }
        : { filters: createEmptyFilters() }
    ),

  applyCollectionFilters: (collectionId, nextFilters) =>
    set((state) => ({
      collectionFiltersById: {
        ...state.collectionFiltersById,
        [collectionId]: cloneFilters(nextFilters),
      },
    })),

  removeCollectionFilter: (collectionId, kind, id) =>
    set((state) => {
      const current = state.collectionFiltersById[collectionId];
      if (!current) {
        return state;
      }
      return {
        collectionFiltersById: {
          ...state.collectionFiltersById,
          [collectionId]: removeFilterFrom(current, kind, id),
        },
      };
    }),

  clearCollectionFilters: (collectionId) =>
    set((state) => {
      if (!(collectionId in state.collectionFiltersById)) {
        return state;
      }
      return {
        collectionFiltersById: {
          ...state.collectionFiltersById,
          [collectionId]: createEmptyFilters(),
        },
      };
    }),

  deleteCollectionFilters: (collectionId) =>
    set((state) => {
      if (!(collectionId in state.collectionFiltersById)) {
        return state;
      }
      const nextMap = { ...state.collectionFiltersById };
      delete nextMap[collectionId];
      return { collectionFiltersById: nextMap };
    }),

  pruneFilterEntityId: (kind, id) =>
    set((state) => {
      let nextCollectionFilters = state.collectionFiltersById;
      let changed = false;

      for (const [collectionId, colFilters] of Object.entries(
        state.collectionFiltersById
      )) {
        const list =
          kind === 'category'
            ? colFilters.categoryIds
            : kind === 'type'
              ? colFilters.typeIds
              : colFilters.keywordIds;
        if (list.includes(id)) {
          if (!changed) {
            nextCollectionFilters = { ...state.collectionFiltersById };
            changed = true;
          }
          nextCollectionFilters[collectionId] = removeFilterFrom(
            colFilters,
            kind,
            id
          );
        }
      }

      if (!changed) {
        return state;
      }

      return { collectionFiltersById: nextCollectionFilters };
    }),

  setViewMode: (viewMode) => set({ viewMode }),

  bumpDataVersion: () =>
    set((state) => ({ dataVersion: state.dataVersion + 1 })),
}));
