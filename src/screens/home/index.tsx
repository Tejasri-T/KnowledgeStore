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
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import { useLibraryStore } from '@/store/library-store';
import { HomeHeader } from './home-header';
import { ItemCard } from './item-card';

type LoadStatus = 'loading' | 'ready' | 'error';

const GRID_GAP = 10;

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
  const viewMode = useLibraryStore((state) => state.viewMode);
  const dataVersion = useLibraryStore((state) => state.dataVersion);
  const setViewMode = useLibraryStore((state) => state.setViewMode);

  const [items, setItems] = useState<ItemWithDetails[]>([]);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<{
    id: string;
    name: string;
  } | null>(null);

  // Monotonic guard so rapid category switches never flash stale query results.
  const requestIdRef = useRef(0);

  const filtersActive = useMemo(() => hasActiveFilters(filters), [filters]);
  const hasCategoryFilterOverride = filters.categoryIds.length > 0;
  const isOthersView =
    !hasCategoryFilterOverride && selectedCategoryId === OTHERS_CATEGORY_ID;
  const includeOthersSubcategories = isOthersView && othersScope === 'all';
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

  const loadLibrary = useCallback(async () => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    setErrorMessage(null);

    try {
      const repos = getRepositories();
      const [itemRows, selectedCategory] = await Promise.all([
        repos.items.query({
          sidebarCategoryId: selectedCategoryId,
          includeSubcategories: includeOthersSubcategories,
          filters,
        }),
        selectedCategoryId && !hasCategoryFilterOverride
          ? repos.categories.getById(selectedCategoryId)
          : Promise.resolve(null),
      ]);

      if (requestIdRef.current !== requestId) {
        return;
      }

      setItems(itemRows);
      setActiveCategory(
        selectedCategory
          ? { id: selectedCategory.id, name: selectedCategory.name }
          : null
      );
      setStatus('ready');
    } catch (error: unknown) {
      if (requestIdRef.current !== requestId) {
        return;
      }
      setErrorMessage(getErrorMessage(error));
      setStatus('error');
    }
  }, [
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

  const listBottomPadding = Math.max(insets.bottom, spacing.lg) + touchTarget.fab + spacing.xl;

  const emptyTitle =
    isOthersView && othersScope === 'direct'
      ? 'No unnamed items in Others'
      : selectedCategoryId
        ? `No items in ${resolvedCategoryTitle ?? 'this category'}`
        : 'No items yet';

  const emptyDescription =
    isOthersView && othersScope === 'direct'
      ? 'Items saved under custom subcategories appear in the All tab.'
      : selectedCategoryId
        ? 'Save something to this category or switch back to All Items from the menu.'
        : 'Save websites, videos, notes, and ideas to build your offline library.';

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

      {status === 'loading' && items.length === 0 ? (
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
          data={items}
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
            items.length === 0 ? styles.emptyListContent : undefined,
            {
              paddingHorizontal: horizontalPadding,
              paddingTop: spacing.md,
              paddingBottom: listBottomPadding,
            },
          ]}
          ListHeaderComponent={
            items.length > 0 ? (
              <AppText
                variant="caption"
                color="textMuted"
                style={{ marginBottom: spacing.sm }}
              >
                {items.length === 1 ? '1 item' : `${items.length} items`}
              </AppText>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyState
              icon="bookmark-outline"
              title={emptyTitle}
              description={emptyDescription}
              actionLabel="Add Item"
              onAction={handleAddItem}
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
