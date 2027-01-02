import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  AppText,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Fab,
  IconButton,
} from '@/components';
import {
  getRepositories,
  type CollectionWithCount,
} from '@/data/repositories';
import { DEFAULT_ITEM_FILTERS, hasActiveFilters } from '@/domain/filters';
import type { ItemWithDetails } from '@/domain/models';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import { useVectorSearch } from '@/hooks/use-vector-search';
import {
  ActiveFiltersBar,
  buildActiveFilterChips,
  type ActiveFilterLabels,
} from '@/screens/home/active-filters-bar';
import { ItemCard } from '@/screens/home/item-card';
import { SearchBar } from '@/screens/home/search-bar';
import { VectorErrorBanner } from '@/screens/home/vector-error-banner';
import { ClassificationFormDialog } from '@/screens/settings/classification-form-dialog';
import {
  useLibraryStore,
  type RemovableFilterKind,
} from '@/store/library-store';
import { hasSearchText } from '@/utils/fts';
import { ItemPickerSheet } from './item-picker-sheet';

export type CollectionDetailScreenProps = {
  collectionId: string;
};

type LoadState = 'loading' | 'ready' | 'not_found' | 'error';

const GRID_GAP = 10;
const EMPTY_LABELS: ActiveFilterLabels = {
  categories: new Map(),
  types: new Map(),
  keywords: new Map(),
};

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

export function CollectionDetailScreen({
  collectionId,
}: CollectionDetailScreenProps) {
  const { borderWidth, colors, radius, shadows, spacing, touchTarget } =
    useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const toast = useToast();

  const viewMode = useLibraryStore((state) => state.viewMode);
  const setViewMode = useLibraryStore((state) => state.setViewMode);
  const dataVersion = useLibraryStore((state) => state.dataVersion);
  const bumpDataVersion = useLibraryStore((state) => state.bumpDataVersion);
  const collectionFilters = useLibraryStore(
    (state) => state.collectionFiltersById[collectionId] ?? DEFAULT_ITEM_FILTERS
  );
  const removeCollectionFilter = useLibraryStore(
    (state) => state.removeCollectionFilter
  );
  const clearCollectionFilters = useLibraryStore(
    (state) => state.clearCollectionFilters
  );
  const deleteCollectionFilters = useLibraryStore(
    (state) => state.deleteCollectionFilters
  );

  const [searchText, setSearchText] = useState('');
  const debouncedSearch = useDebouncedValue(searchText, 220);

  const vectorFilterParams = useMemo(
    () => ({
      collectionId,
      filters: collectionFilters,
    }),
    [collectionId, collectionFilters]
  );

  const vectorSearch = useVectorSearch({
    searchText,
    filterParams: vectorFilterParams,
    dataVersion,
  });

  const isVectorMode = vectorSearch.activeMode === 'vector';
  const isVectorResultsActive = isVectorMode && vectorSearch.hasSubmitted;
  const effectiveSearch =
    !isVectorMode && hasSearchText(searchText) ? debouncedSearch : '';
  const isSearchActive = hasSearchText(effectiveSearch) || isVectorResultsActive;

  const [collection, setCollection] = useState<CollectionWithCount | null>(
    null
  );
  const [items, setItems] = useState<ItemWithDetails[]>([]);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [filterLabels, setFilterLabels] =
    useState<ActiveFilterLabels>(EMPTY_LABELS);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [menuVisible, setMenuVisible] = useState(false);
  const [editDialogVisible, setEditDialogVisible] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [pickerVisible, setPickerVisible] = useState(false);
  const [addingItems, setAddingItems] = useState(false);

  const requestIdRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const isDeletedRef = useRef(false);

  const filtersActive = useMemo(
    () => hasActiveFilters(collectionFilters),
    [collectionFilters]
  );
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

  const activeFilterChips = useMemo(
    () => buildActiveFilterChips(collectionFilters, filterLabels),
    [collectionFilters, filterLabels]
  );

  const loadCollectionData = useCallback(async () => {
    if (isDeletedRef.current) {
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setErrorMessage(null);

    if (!collectionId) {
      setLoadState('not_found');
      return;
    }

    if (hasLoadedOnceRef.current) {
      setIsRefreshing(true);
    }

    try {
      const repos = getRepositories();
      const colRecord = await repos.collections.getById(collectionId);
      if (requestIdRef.current !== requestId) {
        return;
      }

      if (!colRecord) {
        setCollection(null);
        setItems([]);
        setMemberIds([]);
        setLoadState('not_found');
        return;
      }

      const [itemRows, existingIds, categoryRows, typeRows, keywordRows] =
        await Promise.all([
          repos.items.query({
            collectionId,
            search: effectiveSearch,
            filters: collectionFilters,
          }),
          repos.collections.listItemIds(collectionId),
          collectionFilters.categoryIds.length > 0
            ? repos.categories.list()
            : Promise.resolve([]),
          collectionFilters.typeIds.length > 0
            ? repos.types.list()
            : Promise.resolve([]),
          collectionFilters.keywordIds.length > 0
            ? repos.items.listKeywords()
            : Promise.resolve([]),
        ]);

      if (requestIdRef.current !== requestId) {
        return;
      }

      if (collectionFilters.keywordIds.length > 0) {
        const validKeywordIds = new Set(keywordRows.map((k) => k.id));
        const staleKeywordIds = collectionFilters.keywordIds.filter(
          (id) => !validKeywordIds.has(id)
        );
        if (staleKeywordIds.length > 0) {
          const store = useLibraryStore.getState();
          for (const staleId of staleKeywordIds) {
            store.pruneFilterEntityId('keyword', staleId);
          }
          return;
        }
      }

      hasLoadedOnceRef.current = true;
      setCollection(colRecord);
      setItems(itemRows);
      setMemberIds(existingIds);
      setFilterLabels({
        categories: new Map(categoryRows.map((c) => [c.id, c.name])),
        types: new Map(typeRows.map((t) => [t.id, t.name])),
        keywords: new Map(keywordRows.map((k) => [k.id, k.name])),
      });
      setLoadState('ready');
    } catch (error: unknown) {
      if (requestIdRef.current !== requestId) {
        return;
      }
      setErrorMessage(
        getErrorMessage(error, 'Could not load this collection.')
      );
      setLoadState('error');
    } finally {
      if (requestIdRef.current === requestId) {
        setIsRefreshing(false);
      }
    }
  }, [collectionId, effectiveSearch, collectionFilters]);

  useEffect(() => {
    void loadCollectionData();
  }, [loadCollectionData, dataVersion]);

  const navigateBackSafely = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(drawer)/collections');
    }
  }, []);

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

  const handleOpenFilters = useCallback(() => {
    router.push({ pathname: '/filters', params: { collectionId } });
  }, [collectionId]);

  const handleOpenItem = useCallback((item: ItemWithDetails) => {
    router.push({ pathname: '/item/[id]', params: { id: item.id } });
  }, []);

  const handleRemoveItem = useCallback(
    async (item: ItemWithDetails) => {
      try {
        await getRepositories().collections.removeItem(collectionId, item.id);
        bumpDataVersion();
        toast.show({
          message: `Removed "${item.name}" from collection.`,
          variant: 'info',
          actionLabel: 'Undo',
          onAction: () => {
            void getRepositories()
              .collections.addItem(collectionId, item.id)
              .then(() => {
                bumpDataVersion();
              })
              .catch(() => {
                toast.show({
                  message: 'Could not restore item to collection.',
                  variant: 'error',
                });
              });
          },
        });
      } catch (error: unknown) {
        toast.show({
          message: getErrorMessage(
            error,
            'Could not remove item from collection.'
          ),
          variant: 'error',
        });
      }
    },
    [collectionId, bumpDataVersion, toast]
  );

  const handleAddItems = async (selectedIds: string[]) => {
    if (selectedIds.length === 0 || addingItems) {
      return;
    }

    setAddingItems(true);
    try {
      const result = await getRepositories().collections.addItems(
        collectionId,
        selectedIds
      );
      setPickerVisible(false);
      bumpDataVersion();
      toast.show({
        message:
          result.addedCount === 1
            ? 'Added 1 item to collection.'
            : `Added ${result.addedCount} items to collection.`,
        variant: 'success',
      });
    } catch (error: unknown) {
      toast.show({
        message: getErrorMessage(error, 'Could not add items to collection.'),
        variant: 'error',
      });
    } finally {
      setAddingItems(false);
    }
  };

  const handleSubmitEdit = async (values: {
    name: string;
    description: string;
  }) => {
    if (!collection) {
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      const updated = await getRepositories().collections.update(
        collection.id,
        {
          name: values.name,
          description: values.description || null,
        }
      );
      setEditDialogVisible(false);
      bumpDataVersion();
      toast.show({
        message: `Updated collection "${updated.name}".`,
        variant: 'success',
      });
    } catch (error: unknown) {
      setEditError(
        getErrorMessage(error, 'Could not update collection. Please try again.')
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!collection || deleting) {
      return;
    }

    setDeleting(true);
    try {
      await getRepositories().collections.delete(collection.id);
      isDeletedRef.current = true;
      deleteCollectionFilters(collection.id);
      setDeleteDialogVisible(false);
      bumpDataVersion();
      toast.show({
        message: `Deleted "${collection.name}". Saved items were kept.`,
        variant: 'success',
      });
      navigateBackSafely();
    } catch (error: unknown) {
      toast.show({
        message: getErrorMessage(error, 'Could not delete collection.'),
        variant: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleRemoveChip = useCallback(
    (kind: RemovableFilterKind, id?: string) => {
      removeCollectionFilter(collectionId, kind, id);
    },
    [collectionId, removeCollectionFilter]
  );

  const handleClearAllFilters = useCallback(() => {
    clearCollectionFilters(collectionId);
  }, [collectionId, clearCollectionFilters]);

  const handleClearSearch = useCallback(() => {
    setSearchText('');
    vectorSearch.clearVectorState();
  }, [vectorSearch]);

  const handleClearSearchAndFilters = useCallback(() => {
    setSearchText('');
    vectorSearch.clearVectorState();
    clearCollectionFilters(collectionId);
  }, [vectorSearch, collectionId, clearCollectionFilters]);

  const renderItem = useCallback(
    ({ item }: { item: ItemWithDetails }) => (
      <ItemCard
        item={item}
        mode={viewMode}
        width={isGrid ? gridCardWidth : undefined}
        onPress={handleOpenItem}
        onRemove={(target) => void handleRemoveItem(target)}
        removeAccessibilityLabel={`Remove ${item.name} from ${collection?.name ?? 'collection'}`}
      />
    ),
    [viewMode, isGrid, gridCardWidth, handleOpenItem, handleRemoveItem, collection?.name]
  );

  const keyExtractor = useCallback((item: ItemWithDetails) => item.id, []);

  const ItemSeparator = useCallback(
    () => <View style={{ height: isGrid ? GRID_GAP : spacing.sm }} />,
    [isGrid, spacing.sm]
  );

  const listBottomPadding =
    Math.max(insets.bottom, spacing.lg) + touchTarget.fab + spacing.xl;

  if (loadState === 'loading' && !hasLoadedOnceRef.current) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="small" color={colors.accent} />
        <AppText
          variant="caption"
          color="textMuted"
          style={{ marginTop: spacing.sm }}
        >
          Loading collection...
        </AppText>
      </View>
    );
  }

  if (loadState === 'error') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ErrorState
          title="Could not load collection"
          message={errorMessage ?? 'Please try again.'}
          retryLabel="Try again"
          onRetry={() => {
            setLoadState('loading');
            void loadCollectionData();
          }}
        />
      </View>
    );
  }

  if (loadState === 'not_found' || !collection) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <EmptyState
          icon="layers-outline"
          title="Collection not found"
          description="This collection may have been deleted."
          actionLabel="Go Back"
          onAction={navigateBackSafely}
        />
      </View>
    );
  }

  const displayedItems = isVectorResultsActive
    ? vectorSearch.vectorItems
    : items;
  const activeQueryDisplay = isVectorResultsActive
    ? vectorSearch.submittedQuery
    : effectiveSearch.trim();

  const isNarrowedBySearchOrFilters = isSearchActive || filtersActive;
  const emptyTitle = isVectorResultsActive && vectorSearch.indexedCount === 0
    ? 'No items indexed yet'
    : isNarrowedBySearchOrFilters
      ? 'No matching items'
      : 'This collection is empty';
  const emptyDescription = isVectorResultsActive && vectorSearch.indexedCount === 0
    ? 'Enable and sync Vector Search in Settings to index your saved items.'
    : isNarrowedBySearchOrFilters
      ? isSearchActive && filtersActive
        ? `No items in "${collection.name}" match "${activeQueryDisplay}" with the applied filters.`
        : isVectorResultsActive
          ? `No conceptually similar items in "${collection.name}" matched "${activeQueryDisplay}".`
          : isSearchActive
            ? `No items in "${collection.name}" match "${activeQueryDisplay}".`
            : `No items in "${collection.name}" match the currently applied filters.`
      : 'Add existing items from your library to start organizing this collection.';
  const emptyActionLabel = isSearchActive && filtersActive
    ? 'Clear search & filters'
    : isSearchActive
      ? 'Clear search'
      : filtersActive
        ? 'Clear filters'
        : 'Add Items';
  const emptyAction = isSearchActive && filtersActive
    ? handleClearSearchAndFilters
    : isSearchActive
      ? handleClearSearch
      : filtersActive
        ? handleClearAllFilters
        : () => setPickerVisible(true);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen
        options={{
          title: collection.name,
          headerRight: () => (
            <View style={styles.headerActions}>
              <IconButton
                icon="options-outline"
                accessibilityLabel={
                  filtersActive
                    ? 'Open collection filters (active filters applied)'
                    : 'Open collection filters'
                }
                showBadge={filtersActive}
                onPress={handleOpenFilters}
              />
              <IconButton
                icon={isGrid ? 'list-outline' : 'grid-outline'}
                accessibilityLabel={
                  isGrid ? 'Switch to list view' : 'Switch to grid view'
                }
                onPress={() => void handleToggleViewMode()}
              />
              <IconButton
                icon="ellipsis-vertical"
                accessibilityLabel="Collection options"
                onPress={() => setMenuVisible(true)}
              />
            </View>
          ),
        }}
      />

      {collection.description ? (
        <View
          style={[
            styles.descriptionBanner,
            {
              paddingHorizontal: horizontalPadding,
              paddingTop: spacing.sm,
              paddingBottom: spacing.xs,
            },
          ]}
        >
          <AppText variant="caption" color="textSecondary">
            {collection.description}
          </AppText>
        </View>
      ) : null}

      <SearchBar
        value={searchText}
        onChangeText={setSearchText}
        onClear={handleClearSearch}
        placeholder={
          isVectorMode
            ? 'Describe items in this collection...'
            : 'Search items in this collection...'
        }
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

      {filtersActive ? (
        <ActiveFiltersBar
          chips={activeFilterChips}
          onRemoveChip={handleRemoveChip}
          onClearAll={handleClearAllFilters}
        />
      ) : null}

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
              isNarrowedBySearchOrFilters ? 'search-outline' : 'layers-outline'
            }
            title={emptyTitle}
            description={emptyDescription}
            actionLabel={emptyActionLabel}
            onAction={emptyAction}
          />
        }
      />

      <Fab
        accessibilityLabel="Add items to collection"
        accessibilityHint="Opens a picker to add existing items"
        onPress={() => setPickerVisible(true)}
      />

      <ItemPickerSheet
        visible={pickerVisible}
        collectionName={collection.name}
        existingItemIds={memberIds}
        saving={addingItems}
        onAddItems={(ids) => void handleAddItems(ids)}
        onClose={() => {
          if (!addingItems) {
            setPickerVisible(false);
          }
        }}
      />

      <Modal
        visible={menuVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setMenuVisible(false)}
      >
        <View
          style={[
            styles.menuBackdrop,
            { backgroundColor: colors.overlay, padding: spacing.xl },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss collection options"
            onPress={() => setMenuVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View
            accessibilityViewIsModal
            style={[
              styles.menuCard,
              {
                backgroundColor: colors.surfaceElevated,
                borderRadius: radius.lg,
                borderCurve: 'continuous',
                borderWidth: borderWidth.crisp,
                borderColor: colors.borderStrong,
                boxShadow: shadows.overlay,
                overflow: 'hidden',
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit collection"
              onPress={() => {
                setMenuVisible(false);
                setEditError(null);
                setEditDialogVisible(true);
              }}
              style={({ pressed }) => [
                styles.menuRow,
                {
                  minHeight: touchTarget.min + 6,
                  paddingHorizontal: spacing.lg,
                  gap: spacing.md,
                  borderBottomWidth: borderWidth.hairline,
                  borderBottomColor: colors.border,
                  backgroundColor: pressed
                    ? colors.surfaceSubtle
                    : 'transparent',
                },
              ]}
            >
              <Ionicons
                name="create-outline"
                size={20}
                color={colors.text}
                accessible={false}
              />
              <AppText variant="bodyMedium">Rename / Edit Collection</AppText>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete collection"
              onPress={() => {
                setMenuVisible(false);
                setDeleteDialogVisible(true);
              }}
              style={({ pressed }) => [
                styles.menuRow,
                {
                  minHeight: touchTarget.min + 6,
                  paddingHorizontal: spacing.lg,
                  gap: spacing.md,
                  backgroundColor: pressed
                    ? colors.dangerSoft
                    : 'transparent',
                },
              ]}
            >
              <Ionicons
                name="trash-outline"
                size={20}
                color={colors.dangerText}
                accessible={false}
              />
              <AppText variant="bodyMedium" color="dangerText">
                Delete Collection
              </AppText>
            </Pressable>
          </View>
        </View>
      </Modal>

      <ClassificationFormDialog
        visible={editDialogVisible}
        title="Edit Collection"
        subtitle="Names must be unique (case-insensitive)."
        nameLabel="Collection name"
        namePlaceholder="e.g. Weekend Watchlist"
        initialName={collection.name}
        showDescription
        initialDescription={collection.description ?? ''}
        confirmLabel="Save"
        saving={savingEdit}
        error={editError}
        onClearError={() => setEditError(null)}
        onSubmit={(values) => void handleSubmitEdit(values)}
        onCancel={() => {
          if (!savingEdit) {
            setEditDialogVisible(false);
            setEditError(null);
          }
        }}
      />

      <ConfirmDialog
        visible={deleteDialogVisible}
        title="Delete Collection"
        message={`Delete "${collection.name}"? Deleting this collection will remove its item links, but your saved items will remain in your library.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!deleting) {
            setDeleteDialogVisible(false);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  descriptionBanner: {},
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  menuBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuCard: {
    width: '100%',
    maxWidth: 320,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
