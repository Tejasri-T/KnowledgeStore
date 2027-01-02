import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
  DrawerContentScrollView,
  useDrawerStatus,
  type DrawerContentComponentProps,
} from 'expo-router/drawer';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from './app-text';
import type { IoniconName } from './icon-button';
import {
  getRepositories,
  type CategoryWithCount,
  type CollectionWithCount,
} from '@/data/repositories';
import { OTHERS_CATEGORY_ID } from '@/domain/models';
import { useTheme } from '@/hooks/use-theme';
import { useLibraryStore } from '@/store/library-store';

function getCategoryIcon(
  normalizedName: string,
  selected: boolean
): IoniconName {
  if (normalizedName.includes('tech')) {
    return selected ? 'hardware-chip' : 'hardware-chip-outline';
  }
  if (normalizedName.includes('entertain')) {
    return selected ? 'film' : 'film-outline';
  }
  if (normalizedName.includes('educat') || normalizedName.includes('learn')) {
    return selected ? 'school' : 'school-outline';
  }
  if (normalizedName.includes('lifestyle') || normalizedName.includes('life')) {
    return selected ? 'leaf' : 'leaf-outline';
  }
  if (normalizedName.includes('idea')) {
    return selected ? 'bulb' : 'bulb-outline';
  }
  return selected ? 'folder' : 'folder-outline';
}

type DrawerNavRowProps = {
  label: string;
  icon: IoniconName;
  selected: boolean;
  count?: number;
  indented?: boolean;
  onPress: () => void;
  rightSlot?: React.ReactNode;
};

function DrawerNavRow({
  label,
  icon,
  selected,
  count,
  indented = false,
  onPress,
  rightSlot,
}: DrawerNavRowProps) {
  const { borderWidth, colors, radius, spacing, touchTarget } = useTheme();

  const accessibilityLabel =
    typeof count === 'number' && count > 0
      ? `${label}, ${count} ${count === 1 ? 'item' : 'items'}`
      : label;

  return (
    <View
      style={[
        styles.rowContainer,
        {
          marginHorizontal: spacing.sm,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          backgroundColor: selected ? colors.accentSoft : 'transparent',
          borderWidth: selected ? borderWidth.crisp : 0,
          borderColor: selected ? colors.borderStrong : 'transparent',
          paddingLeft: indented ? spacing.md : 0,
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected }}
        onPress={onPress}
        style={({ pressed }) => [
          styles.rowPressable,
          {
            minHeight: touchTarget.min,
            paddingHorizontal: spacing.md,
            gap: spacing.md,
            borderRadius: radius.md,
            borderCurve: 'continuous',
            backgroundColor:
              pressed && !selected ? colors.surfaceSubtle : 'transparent',
          },
        ]}
      >
        <Ionicons
          name={icon}
          size={indented ? 18 : 20}
          color={selected ? colors.accentText : colors.textSecondary}
          accessible={false}
        />
        <AppText
          variant={selected ? 'label' : 'bodyMedium'}
          color={selected ? 'accentText' : 'text'}
          numberOfLines={1}
          style={styles.rowLabel}
        >
          {label}
        </AppText>
        {typeof count === 'number' && count > 0 ? (
          <AppText
            variant="caption"
            color={selected ? 'accentText' : 'textMuted'}
          >
            {count}
          </AppText>
        ) : null}
      </Pressable>
      {rightSlot}
    </View>
  );
}

const DRAWER_COLLECTIONS_LIMIT = 6;

/**
 * Custom slide-in overlay drawer sidebar.
 * Displays All Items, Categories (with expandable/collapsible Others revealing custom subcategories),
 * Collections (overview row with optional collapsed-by-default capped sub-list), and Settings.
 */
export function DrawerContent(props: DrawerContentComponentProps) {
  const { state, navigation } = props;
  const { borderWidth, colors, motion, spacing, touchTarget } = useTheme();
  const insets = useSafeAreaInsets();
  const drawerStatus = useDrawerStatus();

  const selectedCategoryId = useLibraryStore(
    (store) => store.selectedCategoryId
  );
  const setSelectedCategory = useLibraryStore(
    (store) => store.setSelectedCategory
  );
  const dataVersion = useLibraryStore((store) => store.dataVersion);

  const [categories, setCategories] = useState<CategoryWithCount[]>([]);
  const [collections, setCollections] = useState<CollectionWithCount[]>([]);
  const [totalItemCount, setTotalItemCount] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [othersExpanded, setOthersExpanded] = useState(false);
  const [collectionsExpanded, setCollectionsExpanded] = useState(false);

  const activeRouteName = state.routes[state.index]?.name;
  const isHomeRoute = activeRouteName === 'index';
  const isCollectionsRoute = activeRouteName === 'collections';
  const isSettingsRoute = activeRouteName === 'settings';

  const loadCategories = useCallback(async () => {
    try {
      const repos = getRepositories();
      const [categoryRows, collectionRows, count] = await Promise.all([
        repos.categories.listWithCounts(),
        repos.collections.listWithCounts(),
        repos.items.countAll(),
      ]);
      setCategories(categoryRows);
      setCollections(collectionRows);
      setTotalItemCount(count);
      setLoadError(null);
    } catch (error: unknown) {
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Could not load categories.'
      );
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories, dataVersion, drawerStatus]);

  const { topLevelCategories, othersCategory, customSubcategories } =
    useMemo(() => {
      const topLevel: CategoryWithCount[] = [];
      let others: CategoryWithCount | null = null;
      const custom: CategoryWithCount[] = [];

      for (const category of categories) {
        if (category.id === OTHERS_CATEGORY_ID) {
          others = category;
        } else if (category.parentId === OTHERS_CATEGORY_ID) {
          custom.push(category);
        } else {
          topLevel.push(category);
        }
      }

      return {
        topLevelCategories: topLevel,
        othersCategory: others,
        customSubcategories: custom,
      };
    }, [categories]);

  // Keep Others expanded if the active category is one of its custom subcategories.
  useEffect(() => {
    if (
      selectedCategoryId &&
      customSubcategories.some((cat) => cat.id === selectedCategoryId)
    ) {
      setOthersExpanded(true);
    }
  }, [selectedCategoryId, customSubcategories]);

  const chevronRotation = useSharedValue(othersExpanded ? 180 : 0);

  useEffect(() => {
    chevronRotation.value = withTiming(othersExpanded ? 180 : 0, {
      duration: motion.base,
    });
  }, [chevronRotation, motion.base, othersExpanded]);

  const chevronAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${chevronRotation.value}deg` }],
  }));

  const collectionsChevronRotation = useSharedValue(collectionsExpanded ? 180 : 0);

  useEffect(() => {
    collectionsChevronRotation.value = withTiming(
      collectionsExpanded ? 180 : 0,
      { duration: motion.base }
    );
  }, [collectionsChevronRotation, motion.base, collectionsExpanded]);

  const collectionsChevronAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${collectionsChevronRotation.value}deg` }],
  }));

  const handleSelectAllItems = () => {
    setSelectedCategory(null);
    navigation.navigate('index');
    navigation.closeDrawer();
  };

  const handleSelectCollections = () => {
    navigation.navigate('collections');
    navigation.closeDrawer();
  };

  const handleOpenCollection = (collectionId: string) => {
    navigation.closeDrawer();
    router.push({ pathname: '/collection/[id]', params: { id: collectionId } });
  };

  const visibleDrawerCollections = useMemo(
    () => collections.slice(0, DRAWER_COLLECTIONS_LIMIT),
    [collections]
  );
  const hasMoreCollections = collections.length > DRAWER_COLLECTIONS_LIMIT;

  const handleSelectCategory = (categoryId: string) => {
    setSelectedCategory(categoryId);
    if (categoryId === OTHERS_CATEGORY_ID) {
      setOthersExpanded(true);
    }
    navigation.navigate('index');
    navigation.closeDrawer();
  };

  const othersTotalCount = useMemo(() => {
    if (!othersCategory) {
      return 0;
    }
    return (
      othersCategory.itemCount +
      customSubcategories.reduce((sum, cat) => sum + cat.itemCount, 0)
    );
  }, [othersCategory, customSubcategories]);

  const handleSelectSettings = () => {
    navigation.navigate('settings');
    navigation.closeDrawer();
  };

  const isAllItemsSelected = isHomeRoute && selectedCategoryId === null;
  const isOthersSelected =
    isHomeRoute && selectedCategoryId === OTHERS_CATEGORY_ID;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
        },
      ]}
    >
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + spacing.lg,
            paddingHorizontal: spacing.lg,
            paddingBottom: spacing.md,
            borderBottomWidth: borderWidth.hairline,
            borderBottomColor: colors.border,
            gap: spacing.xs,
          },
        ]}
      >
        <View style={styles.brandRow}>
          <View
            style={[
              styles.brandMark,
              {
                backgroundColor: colors.accentSoft,
                borderColor: colors.borderStrong,
                borderWidth: borderWidth.crisp,
              },
            ]}
          >
            <Ionicons
              name="library-outline"
              size={18}
              color={colors.accentText}
              accessible={false}
            />
          </View>
          <View style={styles.brandText}>
            <AppText variant="heading" numberOfLines={1}>
              KnowledgeStore
            </AppText>
            <AppText variant="caption" color="textMuted">
              Offline Library
            </AppText>
          </View>
        </View>
      </View>

      <DrawerContentScrollView
        {...props}
        contentContainerStyle={{
          paddingTop: spacing.md,
          paddingBottom: spacing.lg,
          gap: spacing.xs,
        }}
      >
        <DrawerNavRow
          label="All Items"
          icon={isAllItemsSelected ? 'albums' : 'albums-outline'}
          selected={isAllItemsSelected}
          count={totalItemCount}
          onPress={handleSelectAllItems}
        />

        <View
          style={[
            styles.divider,
            {
              backgroundColor: colors.border,
              marginVertical: spacing.sm,
              marginHorizontal: spacing.lg,
            },
          ]}
        />

        <AppText
          variant="micro"
          color="textMuted"
          style={{
            paddingHorizontal: spacing.lg,
            paddingBottom: spacing.xs,
            textTransform: 'uppercase',
          }}
        >
          Categories
        </AppText>

        {loadError ? (
          <View
            style={{
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.sm,
              gap: spacing.xs,
            }}
          >
            <AppText variant="caption" color="dangerText">
              {loadError}
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry loading categories"
              onPress={() => void loadCategories()}
              style={{ minHeight: touchTarget.min, justifyContent: 'center' }}
            >
              <AppText variant="label" color="accentText">
                Retry
              </AppText>
            </Pressable>
          </View>
        ) : (
          <View style={{ gap: spacing.xs }}>
            {topLevelCategories.map((category) => {
              const selected =
                isHomeRoute && selectedCategoryId === category.id;
              return (
                <DrawerNavRow
                  key={category.id}
                  label={category.name}
                  icon={getCategoryIcon(category.normalizedName, selected)}
                  selected={selected}
                  count={category.itemCount}
                  onPress={() => handleSelectCategory(category.id)}
                />
              );
            })}

            {othersCategory ? (
              <View style={{ gap: spacing.xs }}>
                <DrawerNavRow
                  label={othersCategory.name}
                  icon={
                    isOthersSelected
                      ? 'ellipsis-horizontal-circle'
                      : 'ellipsis-horizontal-circle-outline'
                  }
                  selected={isOthersSelected}
                  count={othersTotalCount}
                  onPress={() => handleSelectCategory(othersCategory.id)}
                  rightSlot={
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        othersExpanded
                          ? 'Collapse Others subcategories'
                          : 'Expand Others subcategories'
                      }
                      accessibilityState={{ expanded: othersExpanded }}
                      onPress={() => setOthersExpanded((prev) => !prev)}
                      style={({ pressed }) => [
                        styles.expandButton,
                        {
                          width: touchTarget.min,
                          height: touchTarget.min,
                          backgroundColor: pressed
                            ? colors.surfaceSubtle
                            : 'transparent',
                        },
                      ]}
                    >
                      <Animated.View style={chevronAnimatedStyle}>
                        <Ionicons
                          name="chevron-down"
                          size={18}
                          color={
                            isOthersSelected
                              ? colors.accentText
                              : colors.textSecondary
                          }
                          accessible={false}
                        />
                      </Animated.View>
                    </Pressable>
                  }
                />

                {othersExpanded ? (
                  <View
                    style={[
                      styles.subcategoryGroup,
                      {
                        marginLeft: spacing.xl + 4,
                        borderLeftWidth: borderWidth.hairline,
                        borderLeftColor: colors.border,
                        gap: spacing.xs,
                      },
                    ]}
                  >
                    {customSubcategories.length > 0 ? (
                      customSubcategories.map((subcategory) => {
                        const selected =
                          isHomeRoute && selectedCategoryId === subcategory.id;
                        return (
                          <DrawerNavRow
                            key={subcategory.id}
                            label={subcategory.name}
                            icon={selected ? 'bookmark' : 'bookmark-outline'}
                            selected={selected}
                            count={subcategory.itemCount}
                            indented
                            onPress={() => handleSelectCategory(subcategory.id)}
                          />
                        );
                      })
                    ) : (
                      <AppText
                        variant="caption"
                        color="textMuted"
                        style={{
                          paddingHorizontal: spacing.lg,
                          paddingVertical: spacing.sm,
                        }}
                      >
                        No custom categories yet
                      </AppText>
                    )}
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        )}

        <View
          style={[
            styles.divider,
            {
              backgroundColor: colors.border,
              marginVertical: spacing.sm,
              marginHorizontal: spacing.lg,
            },
          ]}
        />

        <AppText
          variant="micro"
          color="textMuted"
          style={{
            paddingHorizontal: spacing.lg,
            paddingBottom: spacing.xs,
            textTransform: 'uppercase',
          }}
        >
          Collections
        </AppText>

        <View style={{ gap: spacing.xs }}>
          <DrawerNavRow
            label="Collections"
            icon={isCollectionsRoute ? 'layers' : 'layers-outline'}
            selected={isCollectionsRoute}
            count={collections.length}
            onPress={handleSelectCollections}
            rightSlot={
              collections.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    collectionsExpanded
                      ? 'Collapse collections list'
                      : 'Expand collections list'
                  }
                  accessibilityState={{ expanded: collectionsExpanded }}
                  onPress={() => setCollectionsExpanded((prev) => !prev)}
                  style={({ pressed }) => [
                    styles.expandButton,
                    {
                      width: touchTarget.min,
                      height: touchTarget.min,
                      backgroundColor: pressed
                        ? colors.surfaceSubtle
                        : 'transparent',
                    },
                  ]}
                >
                  <Animated.View style={collectionsChevronAnimatedStyle}>
                    <Ionicons
                      name="chevron-down"
                      size={18}
                      color={
                        isCollectionsRoute
                          ? colors.accentText
                          : colors.textSecondary
                      }
                      accessible={false}
                    />
                  </Animated.View>
                </Pressable>
              ) : null
            }
          />

          {collectionsExpanded && collections.length > 0 ? (
            <View
              style={[
                styles.subcategoryGroup,
                {
                  marginLeft: spacing.xl + 4,
                  borderLeftWidth: borderWidth.hairline,
                  borderLeftColor: colors.border,
                  gap: spacing.xs,
                },
              ]}
            >
              {visibleDrawerCollections.map((collection) => (
                <DrawerNavRow
                  key={collection.id}
                  label={collection.name}
                  icon="folder-open-outline"
                  selected={false}
                  count={collection.itemCount}
                  indented
                  onPress={() => handleOpenCollection(collection.id)}
                />
              ))}
              {hasMoreCollections ? (
                <DrawerNavRow
                  label="View all collections"
                  icon="arrow-forward-outline"
                  selected={false}
                  indented
                  onPress={handleSelectCollections}
                />
              ) : null}
            </View>
          ) : null}
        </View>

        <View
          style={[
            styles.divider,
            {
              backgroundColor: colors.border,
              marginVertical: spacing.sm,
              marginHorizontal: spacing.lg,
            },
          ]}
        />

        <DrawerNavRow
          label="Settings"
          icon={isSettingsRoute ? 'settings' : 'settings-outline'}
          selected={isSettingsRoute}
          onPress={handleSelectSettings}
        />
      </DrawerContentScrollView>

      <View
        style={[
          styles.footer,
          {
            paddingHorizontal: spacing.lg,
            paddingTop: spacing.sm,
            paddingBottom: insets.bottom + spacing.md,
            borderTopWidth: borderWidth.hairline,
            borderTopColor: colors.border,
          },
        ]}
      >
        <View style={styles.footerRow}>
          <Ionicons
            name="shield-checkmark-outline"
            size={14}
            color={colors.textMuted}
            accessible={false}
          />
          <AppText variant="micro" color="textMuted">
            Stored locally · Offline-first
          </AppText>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {},
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  brandMark: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    flex: 1,
    gap: 1,
  },
  rowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  rowPressable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowLabel: {
    flex: 1,
  },
  expandButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  subcategoryGroup: {
    paddingVertical: 2,
  },
  divider: {
    height: 1,
  },
  footer: {},
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
