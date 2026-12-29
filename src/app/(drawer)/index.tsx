import { router, useNavigation } from 'expo-router';
import type { DrawerNavigationProp } from 'expo-router/drawer';
import type { ParamListBase } from 'expo-router/react-navigation';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  AppButton,
  AppText,
  Chip,
  IconButton,
  RoutePlaceholder,
} from '@/components';
import {
  getDatabaseDiagnostics,
  type DatabaseDiagnostics,
} from '@/data/database';
import { getRepositories } from '@/data/repositories';
import { useTheme } from '@/hooks/use-theme';
import { useLibraryStore } from '@/store/library-store';

/**
 * Temporary Stage 5 Home placeholder inside the slide-in Drawer shell.
 * Replaced by the real Grid/List library screen in Stage 6.
 */
export default function DrawerHomePlaceholder() {
  const { borderWidth, colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<DrawerNavigationProp<ParamListBase>>();

  const selectedCategoryId = useLibraryStore(
    (state) => state.selectedCategoryId
  );
  const dataVersion = useLibraryStore((state) => state.dataVersion);

  const [scopeTitle, setScopeTitle] = useState('All Items');
  const [dbInfo, setDbInfo] = useState<DatabaseDiagnostics | null>(null);

  useEffect(() => {
    let cancelled = false;

    if (!selectedCategoryId) {
      setScopeTitle('All Items');
      return;
    }

    getRepositories()
      .categories.getById(selectedCategoryId)
      .then((category) => {
        if (!cancelled) {
          setScopeTitle(category?.name ?? 'All Items');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setScopeTitle('All Items');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCategoryId, dataVersion]);

  useEffect(() => {
    let cancelled = false;

    getDatabaseDiagnostics()
      .then((diagnostics) => {
        if (!cancelled) {
          setDbInfo(diagnostics);
        }
      })
      .catch(() => {
        // Non-fatal in placeholder view.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View
        style={{
          paddingTop: insets.top + spacing.xs,
          paddingHorizontal: spacing.sm,
          paddingBottom: spacing.xs,
          backgroundColor: colors.surface,
          borderBottomWidth: borderWidth.hairline,
          borderBottomColor: colors.border,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        }}
      >
        <IconButton
          icon="menu-outline"
          accessibilityLabel="Open navigation drawer"
          onPress={() => navigation.openDrawer()}
        />
        <AppText variant="heading" numberOfLines={1} style={{ flex: 1 }}>
          {scopeTitle}
        </AppText>
      </View>

      <RoutePlaceholder
        icon="library-outline"
        stageLabel="Stage 5 · Navigation Shell"
        title={scopeTitle}
        description="Slide-in overlay drawer is wired. Swipe from the left edge or tap the menu button to switch categories or open Settings."
        meta={
          selectedCategoryId
            ? `Active category ID: ${selectedCategoryId}`
            : 'Showing scope: All Items'
        }
      >
        {dbInfo ? (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: spacing.xs,
              marginBottom: spacing.xs,
            }}
          >
            <Chip
              label={`${dbInfo.categoryCount} categories`}
              size="sm"
              variant="accent"
            />
            <Chip label={`${dbInfo.typeCount} types`} size="sm" />
            <Chip label={`${dbInfo.itemCount} items`} size="sm" />
            <Chip
              label={dbInfo.ftsAvailable ? 'FTS5 Ready' : 'FTS5 Missing'}
              size="sm"
              variant={dbInfo.ftsAvailable ? 'accent' : 'neutral'}
            />
          </View>
        ) : null}

        <AppButton
          title="Test Add Item (/item/form)"
          onPress={() => router.push('/item/form')}
        />
        <AppButton
          title="Test Item Detail (/item/sample-1)"
          variant="secondary"
          onPress={() =>
            router.push({ pathname: '/item/[id]', params: { id: 'sample-1' } })
          }
        />
        <AppButton
          title="Test Filters (/filters)"
          variant="secondary"
          onPress={() => router.push('/filters')}
        />
        <AppButton
          title="Manage Categories"
          variant="ghost"
          onPress={() => router.push('/settings/categories')}
        />
        <AppButton
          title="Manage Types"
          variant="ghost"
          onPress={() => router.push('/settings/types')}
        />
      </RoutePlaceholder>
    </View>
  );
}
