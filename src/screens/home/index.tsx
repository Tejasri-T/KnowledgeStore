import { router, useNavigation } from 'expo-router';
import type { DrawerNavigationProp } from 'expo-router/drawer';
import type { ParamListBase } from 'expo-router/react-navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Chip, EmptyState, ErrorState, Fab } from '@/components';
import { getRepositories } from '@/data/repositories';
import { hasActiveFilters } from '@/domain/filters';
import { OTHERS_CATEGORY_ID, type ItemWithDetails } from '@/domain/models';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import { useVectorSearch } from '@/hooks/use-vector-search';
import { useLibraryStore } from '@/store/library-store';
import { hasSearchText } from '@/utils/fts';
import {
  ActiveFiltersBar,
  buildActiveFilterChips,
  type ActiveFilterLabels,
} from './active-filters-bar';
import { HomeHeader } from './home-header';
import { ItemCard } from './item-card';
import { SearchBar } from './search-bar';
import { VectorErrorBanner } from './vector-error-banner';

type LoadStatus = 'loading' | 'ready' | 'error';

const GRID_GAP = 10;
const EMPTY_LABELS: ActiveFilterLabels = {
  categories: new Map(),
  types: new Map(),
  keywords: new Map(),
};

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'Could not load your saved items from local storage.';
}

export function HomeScreen() {
  const { borderWidth, colors, spacing, touchTarget } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const toast = useToast();
  const navigation = useNavigation<DrawerNavigationProp<ParamListBase>>();

  const selectedCategoryId = useLibraryStore(
    (state) => state.selectedCategoryId
  );
  const othersScope = useLibraryStore((state) => state.othersScope);
  const setOthersScope = useLibraryStore((state) => state.setOthersScope);
  const filters = useLibraryStore((state) => state.filters);
  const removeFilter = useLibraryStore((state) => state.removeFilter);
  const clearFilters = useLibraryStore((state) => state.clearFilters);
  const viewMode = useLibraryStore((state) => state.viewMode);
  const dataVersion = useLibraryStore((state) => state.dataVersion);
  const setViewMode = useLibraryStore((state) => state.setViewMode);

  const [searchText, setSearchText] = useState('');
  const debouncedSearch = useDebouncedValue(searchText, 220);

  const hasCategoryFilterOverride = filters.categoryIds.length > 0;
  const isOthersView =
    !hasCategoryFilterOverride && selectedCategoryId === OTHERS_CATEGORY_ID;
  const includeOthersSubcategories = isOthersView && othersScope === 'all';

  const vectorFilterParams = useMemo(
    () => ({
      sidebarCategoryId: selectedCategoryId,
      includeSubcategories: includeOthersSubcategories,
      filters,
    }),
    [selectedCategoryId, includeOthersSubcategories, filters]
  );

  const vectorSearch = useVectorSearch({
    searchText,
    filterParams: vectorFilterParams,
    dataVersion,
  });

  const isVectorMode = vectorSearch.activeMode === 'vector';
  const isVectorResultsActive = isVectorMode && vectorSearch.hasSubmitted;
  // Normal search keeps exact live 220 ms debounce; Vector mode never fires FTS5 while typing.
  const effectiveSearch =
    !isVectorMode && hasSearchText(searchText) ? debouncedSearch : '';
  const isSearchActive = hasSearchText(effectiveSearch) || isVectorResultsActive;

  const [items, setItems] = useState<ItemWithDetails[]>([]);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [filterLabels, setFilterLabels] =
    useState<ActiveFilterLabels>(EMPTY_LABELS);

  // Monotonic guard so rapid typing, category switches, or filter changes never flash stale results.
  const requestIdRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const filtersActive = useMemo(() => hasActiveFilters(filters), [filters]);
  const isGrid = viewMode === 'grid';

  const horizontalPadding = spacing.lg;
  const gridCardWidth = useMemo(
    () =>
      Math.max(
        120,
        Math.floor((screenWidth - horizontalPadding * 2 - GRID_GAP) / 2)
      ),
    [screenWidth, horizontalPadding]
  );

  const resolvedCategoryTitle =
    selectedCategoryId && activeCategory?.id === selectedCategoryId
      ? activeCategory.name
      : null;

  const headerTitle = hasCategoryFilterOverride
    ? 'Filtered Results'
    : selectedCategoryId
      ? (resolvedCategoryTitle ?? 'Category')
      : 'All Items';

  const activeFilterChips = useMemo(
    () => buildActiveFilterChips(filters, filterLabels),
    [filters, filterLabels]
  );

  const loadLibrary = useCallback(async () => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    setErrorMessage(null);
    if (hasLoadedOnceRef.current) {
      setIsRefreshing(true);
    }

    try {
      const repos = getRepositories();
      const [
        itemRows,
        selectedCategory,
        categoryRows,
        typeRows,
        keywordRows,
      ] = await Promise.all([
        repos.items.query({
          search: effectiveSearch,
          sidebarCategoryId: selectedCategoryId,
          includeSubcategories: includeOthersSubcategories,
          filters,
        }),
        selectedCategoryId && !hasCategoryFilterOverride
          ? repos.categories.getById(selectedCategoryId)
          : Promise.resolve(null),
        filters.categoryIds.length > 0
          ? repos.categories.list()
          : Promise.resolve([]),
        filters.typeIds.length > 0 ? repos.types.list() : Promise.resolve([]),
        filters.keywordIds.length > 0
          ? repos.items.listKeywords()
          : Promise.resolve([]),
      ]);

      if (requestIdRef.current !== requestId) {
        return;
      }

      if (filters.keywordIds.length > 0) {
        const validKeywordIds = new Set(keywordRows.map((k) => k.id));
        const staleKeywordIds = filters.keywordIds.filter(
          (id) => !validKeywordIds.has(id)
        );
        if (staleKeywordIds.length > 0) {
          const store = useLibraryStore.getState();
          for (const staleId of staleKeywordIds) {
            store.removeFilter('keyword', staleId);
          }
          return;
        }
      }

      hasLoadedOnceRef.current = true;
      setItems(itemRows);
      setActiveCategory(
        selectedCategory
          ? { id: selectedCategory.id, name: selectedCategory.name }
          : null
      );
      setFilterLabels({
        categories: new Map(categoryRows.map((c) => [c.id, c.name])),
        types: new Map(typeRows.map((t) => [t.id, t.name])),
        keywords: new Map(keywordRows.map((k) => [k.id, k.name])),
      });
      setStatus('ready');
    } catch (error: unknown) {
      if (requestIdRef.current !== requestId) {
        return;
      }
      setErrorMessage(getErrorMessage(error));
      setStatus('error');
    } finally {
      if (requestIdRef.current === requestId) {
        setIsRefreshing(false);
      }
    }
  }, [
    effectiveSearch,
    selectedCategoryId,
    includeOthersSubcategories,
    filters,
    hasCategoryFilterOverride,
  ]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary, dataVersion]);

  const handleToggleViewMode = useCallback(async () => {
    const previousMode = useLibraryStore.getState().viewMode;
    const nextMode = previousMode === 'grid' ? 'list' : 'grid';

    setViewMode(nextMode);
    try {
      await getRepositories().preferences.setViewMode(nextMode);
    } catch {
      setViewMode(previousMode);
      toast.show({
        message: 'Could not save display preference.',
        variant: 'error',
      });
    }
  }, [setViewMode, toast]);

  const handleClearSearch = useCallback(() => {
    setSearchText('');
    vectorSearch.clearVectorState();
  }, [vectorSearch]);

  const handleClearSearchAndFilters = useCallback(() => {
    setSearchText('');
    vectorSearch.clearVectorState();
    clearFilters();
  }, [vectorSearch, clearFilters]);

  const handleOpenItem = useCallback((item: ItemWithDetails) => {
    router.push({ pathname: '/item/[id]', params: { id: item.id } });
  }, []);

  const handleAddItem = useCallback(() => {
    router.push('/item/form');
  }, []);

  const handleOpenFilters = useCallback(() => {
    router.push('/filters');
  }, []);

  const handleRetry = useCallback(() => {
    setStatus('loading');
    void loadLibrary();
  }, [loadLibrary]);

  const renderItem = useCallback(
    ({ item }: { item: ItemWithDetails }) => (
      <ItemCard
        item={item}
        mode={viewMode}
        width={isGrid ? gridCardWidth : undefined}
        onPress={handleOpenItem}
      />
    ),
    [viewMode, isGrid, gridCardWidth, handleOpenItem]
  );

  const keyExtractor = useCallback((item: ItemWithDetails) => item.id, []);

  const ItemSeparator = useCallback(
    () => <View style={{ height: isGrid ? GRID_GAP : spacing.sm }} />,
    [isGrid, spacing.sm]
  );

  const listBottomPadding =
    Math.max(insets.bottom, spacing.lg) + touchTarget.fab + spacing.xl;

  const displayedItems = isVectorResultsActive
    ? vectorSearch.vectorItems
    : items;

  const isNarrowedBySearchOrFilters = isSearchActive || filtersActive;
  const activeQueryDisplay = isVectorResultsActive
    ? vectorSearch.submittedQuery
    : effectiveSearch.trim();

  const emptyTitle = isVectorResultsActive && vectorSearch.indexedCount === 0
    ? 'No items indexed yet'
    : isNarrowedBySearchOrFilters
      ? 'No matching items'
      : isOthersView && othersScope === 'direct'
        ? 'No unnamed items in Others'
        : selectedCategoryId
          ? `No items in ${resolvedCategoryTitle ?? 'this category'}`
          : 'No items yet';

  const emptyDescription = isVectorResultsActive && vectorSearch.indexedCount === 0
    ? 'Enable and sync Vector Search in Settings to index your saved items.'
    : isSearchActive && filtersActive
      ? `No items match "${activeQueryDisplay}" with the applied filters.`
      : isVectorResultsActive
        ? `No conceptually similar items matched "${activeQueryDisplay}".`
        : isSearchActive
          ? `No items match "${activeQueryDisplay}". Try another prefix or fewer words.`
          : filtersActive
            ? 'No items match the currently applied filters.'
            : isOthersView && othersScope === 'direct'
              ? 'Items saved under custom subcategories appear in the All tab.'
              : selectedCategoryId
                ? 'Save something to this category or switch back to All Items from the menu.'
                : 'Save websites, videos, notes, and ideas to build your offline library.';

  const emptyActionLabel = isSearchActive && filtersActive
    ? 'Clear search & filters'
    : isSearchActive
      ? 'Clear search'
      : filtersActive
        ? 'Clear filters'
        : 'Add Item';

  const emptyAction = isSearchActive && filtersActive
    ? handleClearSearchAndFilters
    : isSearchActive
      ? handleClearSearch
      : filtersActive
        ? clearFilters
        : handleAddItem;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <HomeHeader
        title={headerTitle}
        viewMode={viewMode}
        hasActiveFilters={filtersActive}
        onOpenDrawer={() => navigation.openDrawer()}
        onOpenFilters={handleOpenFilters}
        onToggleViewMode={() => void handleToggleViewMode()}
      />

      <SearchBar
        value={searchText}
        onChangeText={setSearchText}
        onClear={handleClearSearch}
        searchMode={vectorSearch.activeMode}
        onToggleVectorMode={vectorSearch.toggleVectorMode}
        setupMessage={vectorSearch.setupMessage}
        onSubmitSearch={() => void vectorSearch.submitVectorSearch()}
        isVectorLoading={vectorSearch.isVectorLoading}
        showSubmitHint={vectorSearch.isUnsubmitted}
      />

      {isVectorMode && vectorSearch.vectorError ? (
        <VectorErrorBanner
          message={vectorSearch.vectorError}
          onSwitchToNormal={vectorSearch.switchToNormalMode}
        />
      ) : null}

      {isOthersView ? (
        <View
          style={[
            styles.othersTabsRow,
            {
              paddingHorizontal: horizontalPadding,
              paddingVertical: spacing.sm,
              gap: spacing.sm,
              borderBottomWidth: borderWidth.hairline,
              borderBottomColor: colors.border,
              backgroundColor: colors.background,
            },
          ]}
        >
          <Chip
            label="All"
            variant="filter"
            size="sm"
            selected={othersScope === 'all'}
            onPress={() => setOthersScope('all')}
          />
          <Chip
            label="Others only"
            variant="filter"
            size="sm"
            selected={othersScope === 'direct'}
            onPress={() => setOthersScope('direct')}
          />
        </View>
      ) : null}

      {filtersActive ? (
        <ActiveFiltersBar
          chips={activeFilterChips}
          onRemoveChip={removeFilter}
          onClearAll={clearFilters}
        />
      ) : null}

      {status === 'loading' && !hasLoadedOnceRef.current ? (
        <View style={styles.centered}>
          <ActivityIndicator size="small" color={colors.accent} />
          <AppText
            variant="caption"
            color="textMuted"
            style={{ marginTop: spacing.sm }}
          >
            Loading library...
          </AppText>
        </View>
      ) : status === 'error' ? (
        <View style={styles.centered}>
          <ErrorState
            title="Could not load library"
            message={
              errorMessage ??
              'Could not load your saved items from local storage.'
            }
            retryLabel="Try again"
            onRetry={handleRetry}
          />
        </View>
      ) : (
        <FlatList
          key={viewMode}
          data={displayedItems}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          numColumns={isGrid ? 2 : 1}
          columnWrapperStyle={isGrid ? { gap: GRID_GAP } : undefined}
          ItemSeparatorComponent={ItemSeparator}
          initialNumToRender={10}
          windowSize={7}
          removeClippedSubviews={Platform.OS === 'android'}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            displayedItems.length === 0 ? styles.emptyListContent : undefined,
            {
              paddingHorizontal: horizontalPadding,
              paddingTop: spacing.md,
              paddingBottom: listBottomPadding,
            },
          ]}
          ListHeaderComponent={
            displayedItems.length > 0 ? (
              <View
                style={[
                  styles.countRow,
                  { marginBottom: spacing.sm, gap: spacing.sm },
                ]}
              >
                <AppText variant="caption" color="textMuted">
                  {displayedItems.length === 1
                    ? '1 item'
                    : `${displayedItems.length} items`}
                </AppText>
                {isVectorResultsActive ? (
                  <AppText variant="micro" color="accentText">
                    By similarity
                  </AppText>
                ) : null}
                {isRefreshing || vectorSearch.isVectorLoading ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : null}
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyState
              icon={
                isNarrowedBySearchOrFilters
                  ? 'search-outline'
                  : 'bookmark-outline'
              }
              title={emptyTitle}
              description={emptyDescription}
              actionLabel={emptyActionLabel}
              onAction={emptyAction}
            />
          }
        />
      )}

      <Fab
        accessibilityLabel="Add new item"
        accessibilityHint="Opens the Add Item form"
        onPress={handleAddItem}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  othersTabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
});
