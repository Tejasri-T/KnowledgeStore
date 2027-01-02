import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  AppButton,
  AppText,
  Chip,
  ConfirmDialog,
  ErrorState,
  IconButton,
} from '@/components';
import { getRepositories, type CategoryWithCount } from '@/data/repositories';
import { OTHERS_CATEGORY_ID } from '@/domain/models';
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import { useLibraryStore } from '@/store/library-store';
import { ClassificationFormDialog } from './classification-form-dialog';

type DialogState =
  | { mode: 'closed' }
  | { mode: 'create' }
  | { mode: 'edit'; category: CategoryWithCount };

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

function formatItemCount(count: number): string {
  return count === 1 ? '1 item' : `${count} items`;
}

type CategoryRowProps = {
  category: CategoryWithCount;
  indented?: boolean;
  isLast?: boolean;
  onEdit: (category: CategoryWithCount) => void;
  onDelete: (category: CategoryWithCount) => void;
  subcategoryCount?: number;
};

function CategoryRow({
  category,
  indented = false,
  isLast = false,
  onEdit,
  onDelete,
  subcategoryCount = 0,
}: CategoryRowProps) {
  const { borderWidth, colors, spacing } = useTheme();
  const isProtected =
    category.isFallback || category.id === OTHERS_CATEGORY_ID;

  const badgeLabel = isProtected
    ? 'Protected'
    : category.parentId === null
      ? 'Main'
      : 'Custom';

  const metaText =
    isProtected && subcategoryCount > 0
      ? `${formatItemCount(category.itemCount)} direct · ${subcategoryCount} custom`
      : formatItemCount(category.itemCount);

  return (
    <View
      style={[
        styles.row,
        {
          paddingLeft: indented ? spacing.xl + spacing.sm : spacing.lg,
          paddingRight: spacing.sm,
          paddingVertical: spacing.md,
          borderBottomWidth: isLast ? 0 : borderWidth.hairline,
          borderBottomColor: colors.border,
          backgroundColor: colors.surface,
          gap: spacing.sm,
        },
      ]}
    >
      {indented ? (
        <Ionicons
          name="return-down-forward-outline"
          size={16}
          color={colors.textMuted}
          accessible={false}
        />
      ) : (
        <Ionicons
          name={isProtected ? 'shield-checkmark-outline' : 'folder-outline'}
          size={18}
          color={isProtected ? colors.accentText : colors.textSecondary}
          accessible={false}
        />
      )}

      <View style={styles.rowBody}>
        <View style={styles.titleRow}>
          <AppText variant="bodyMedium" numberOfLines={1} style={styles.rowName}>
            {category.name}
          </AppText>
          <Chip
            label={badgeLabel}
            size="sm"
            variant={isProtected ? 'accent' : 'neutral'}
          />
        </View>
        {category.description ? (
          <AppText variant="caption" color="textSecondary" numberOfLines={1}>
            {category.description}
          </AppText>
        ) : null}
        <AppText variant="caption" color="textMuted">
          {metaText}
        </AppText>
      </View>

      {isProtected ? (
        <View style={styles.lockWrap}>
          <Ionicons
            name="lock-closed-outline"
            size={18}
            color={colors.textMuted}
            accessibilityLabel="Protected fallback category"
          />
        </View>
      ) : (
        <View style={styles.actions}>
          <IconButton
            icon="create-outline"
            accessibilityLabel={`Rename category ${category.name}`}
            color={colors.textSecondary}
            onPress={() => onEdit(category)}
          />
          <IconButton
            icon="trash-outline"
            accessibilityLabel={`Delete category ${category.name}`}
            color={colors.dangerText}
            onPress={() => onDelete(category)}
          />
        </View>
      )}
    </View>
  );
}

export function ManageCategoriesScreen() {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const bumpDataVersion = useLibraryStore((state) => state.bumpDataVersion);
  const dataVersion = useLibraryStore((state) => state.dataVersion);

  const [categories, setCategories] = useState<CategoryWithCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [dialogState, setDialogState] = useState<DialogState>({ mode: 'closed' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<CategoryWithCount | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);
  const hasLoadedRef = useRef(false);

  const loadCategories = useCallback(async (showSpinner = false) => {
    if (showSpinner) {
      setLoading(true);
    }
    try {
      const rows = await getRepositories().categories.listWithCounts();
      hasLoadedRef.current = true;
      setCategories(rows);
      setLoadError(null);
    } catch (error: unknown) {
      setLoadError(getErrorMessage(error, 'Could not load categories.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCategories(!hasLoadedRef.current);
  }, [loadCategories, dataVersion]);

  const { topLevel, othersCategory, customSubcategories } = useMemo(() => {
    const top: CategoryWithCount[] = [];
    let others: CategoryWithCount | null = null;
    const custom: CategoryWithCount[] = [];

    for (const category of categories) {
      if (category.id === OTHERS_CATEGORY_ID) {
        others = category;
      } else if (category.parentId === OTHERS_CATEGORY_ID) {
        custom.push(category);
      } else {
        top.push(category);
      }
    }

    return {
      topLevel: top,
      othersCategory: others,
      customSubcategories: custom,
    };
  }, [categories]);

  const handleOpenCreate = () => {
    setFormError(null);
    setDialogState({ mode: 'create' });
  };

  const handleOpenEdit = (category: CategoryWithCount) => {
    setFormError(null);
    setDialogState({ mode: 'edit', category });
  };

  const handleCloseDialog = () => {
    if (!saving) {
      setDialogState({ mode: 'closed' });
      setFormError(null);
    }
  };

  const handleSubmitDialog = async (values: {
    name: string;
    description: string;
  }) => {
    if (dialogState.mode === 'closed') {
      return;
    }

    setSaving(true);
    setFormError(null);

    try {
      const repos = getRepositories();
      if (dialogState.mode === 'create') {
        const created = await repos.categories.create({
          name: values.name,
          description: values.description || null,
          parentId: null,
        });
        toast.show({
          message: `Added main category "${created.name}".`,
          variant: 'success',
        });
      } else {
        const updated = await repos.categories.rename(
          dialogState.category.id,
          values.name,
          values.description || null
        );
        toast.show({
          message: `Updated category "${updated.name}".`,
          variant: 'success',
        });
      }

      setDialogState({ mode: 'closed' });
      bumpDataVersion();
    } catch (error: unknown) {
      setFormError(
        getErrorMessage(error, 'Could not save category. Please try again.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) {
      return;
    }

    setDeleting(true);
    try {
      const result = await getRepositories().categories.delete(deleteTarget.id);

      // Keep active sidebar scope and applied category filters valid after deletion.
      const store = useLibraryStore.getState();
      if (store.filters.categoryIds.includes(deleteTarget.id)) {
        store.removeFilter('category', deleteTarget.id);
      }
      store.pruneFilterEntityId('category', deleteTarget.id);
      if (useLibraryStore.getState().selectedCategoryId === deleteTarget.id) {
        useLibraryStore.getState().setSelectedCategory(OTHERS_CATEGORY_ID);
      } else if (
        useLibraryStore.getState().overriddenCategoryId === deleteTarget.id
      ) {
        useLibraryStore.setState({
          overriddenCategoryId: OTHERS_CATEGORY_ID,
          overriddenOthersScope: 'all',
        });
      }

      const movedNote =
        result.reassignedItemCount > 0
          ? ` (${result.reassignedItemCount} ${result.reassignedItemCount === 1 ? 'item' : 'items'} moved to Others)`
          : '';
      toast.show({
        message: `Deleted "${deleteTarget.name}"${movedNote}.`,
        variant: 'success',
      });

      setDeleteTarget(null);
      bumpDataVersion();
    } catch (error: unknown) {
      toast.show({
        message: getErrorMessage(error, 'Could not delete category.'),
        variant: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  const deleteMessage = deleteTarget
    ? deleteTarget.itemCount > 0
      ? `Delete "${deleteTarget.name}"? ${formatItemCount(deleteTarget.itemCount)} currently in this category will be reassigned to "Others".`
      : `Delete "${deleteTarget.name}"? No items are currently assigned to this category.`
    : '';

  if (loading) {
    return (
      <View
        style={[
          styles.centered,
          { backgroundColor: colors.background, gap: spacing.sm },
        ]}
      >
        <ActivityIndicator size="small" color={colors.accent} />
        <AppText variant="caption" color="textMuted">
          Loading categories...
        </AppText>
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ErrorState
          title="Could not load categories"
          message={loadError}
          retryLabel="Retry"
          onRetry={() => void loadCategories(true)}
        />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: Math.max(insets.bottom, spacing.xl) + spacing.lg,
          gap: spacing.lg,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.topBanner,
            {
              backgroundColor: colors.surface,
              borderRadius: radius.lg,
              borderCurve: 'continuous',
              borderWidth: borderWidth.crisp,
              borderColor: colors.borderStrong,
              padding: spacing.lg,
              gap: spacing.md,
              boxShadow: shadows.card,
            },
          ]}
        >
          <View style={{ gap: spacing.xs }}>
            <AppText variant="bodyMedium">
              {categories.length}{' '}
              {categories.length === 1 ? 'category' : 'categories'}
            </AppText>
            <AppText variant="caption" color="textMuted">
              Add main categories shown in the sidebar. Custom categories are
              created when adding or editing an item under Others. Deleting any
              category reassigns its items to Others.
            </AppText>
          </View>
          <AppButton
            title="Add Category"
            variant="primary"
            icon={
              <Ionicons
                name="add"
                size={18}
                color={colors.onAccent}
                accessible={false}
              />
            }
            onPress={handleOpenCreate}
          />
        </View>

        {topLevel.length > 0 ? (
          <View style={{ gap: spacing.xs }}>
            <AppText
              variant="micro"
              color="textMuted"
              style={{
                paddingHorizontal: spacing.xs,
                textTransform: 'uppercase',
              }}
            >
              Main Categories
            </AppText>
            <View
              style={[
                styles.card,
                {
                  borderRadius: radius.lg,
                  borderCurve: 'continuous',
                  borderWidth: borderWidth.crisp,
                  borderColor: colors.borderStrong,
                  boxShadow: shadows.card,
                },
              ]}
            >
              {topLevel.map((category, index) => (
                <CategoryRow
                  key={category.id}
                  category={category}
                  isLast={index === topLevel.length - 1}
                  onEdit={handleOpenEdit}
                  onDelete={setDeleteTarget}
                />
              ))}
            </View>
          </View>
        ) : null}

        {othersCategory ? (
          <View style={{ gap: spacing.xs }}>
            <AppText
              variant="micro"
              color="textMuted"
              style={{
                paddingHorizontal: spacing.xs,
                textTransform: 'uppercase',
              }}
            >
              Fallback & Custom Subcategories
            </AppText>
            <View
              style={[
                styles.card,
                {
                  borderRadius: radius.lg,
                  borderCurve: 'continuous',
                  borderWidth: borderWidth.crisp,
                  borderColor: colors.borderStrong,
                  boxShadow: shadows.card,
                },
              ]}
            >
              <CategoryRow
                category={othersCategory}
                subcategoryCount={customSubcategories.length}
                isLast={customSubcategories.length === 0}
                onEdit={handleOpenEdit}
                onDelete={setDeleteTarget}
              />

              {customSubcategories.map((subcategory, index) => (
                <CategoryRow
                  key={subcategory.id}
                  category={subcategory}
                  indented
                  isLast={index === customSubcategories.length - 1}
                  onEdit={handleOpenEdit}
                  onDelete={setDeleteTarget}
                />
              ))}

              {customSubcategories.length === 0 ? (
                <View
                  style={{
                    paddingHorizontal: spacing.xl + spacing.sm,
                    paddingVertical: spacing.md,
                    borderTopWidth: borderWidth.hairline,
                    borderTopColor: colors.border,
                    backgroundColor: colors.surfaceSubtle,
                  }}
                >
                  <AppText variant="caption" color="textMuted">
                    No custom categories yet. Create one when adding or editing
                    an item by choosing Others.
                  </AppText>
                </View>
              ) : null}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <ClassificationFormDialog
        visible={dialogState.mode !== 'closed'}
        title={
          dialogState.mode === 'create' ? 'Add Main Category' : 'Edit Category'
        }
        subtitle={
          dialogState.mode === 'create'
            ? 'New main categories appear directly in the sidebar. Custom categories are created along with items.'
            : 'Names must be unique (case-insensitive).'
        }
        nameLabel="Category name"
        namePlaceholder="e.g. Cooking, Finance, Travel"
        initialName={dialogState.mode === 'edit' ? dialogState.category.name : ''}
        showDescription
        initialDescription={
          dialogState.mode === 'edit'
            ? dialogState.category.description ?? ''
            : ''
        }
        confirmLabel={dialogState.mode === 'create' ? 'Add' : 'Save'}
        saving={saving}
        error={formError}
        onClearError={() => setFormError(null)}
        onSubmit={(values) => void handleSubmitDialog(values)}
        onCancel={handleCloseDialog}
      />

      <ConfirmDialog
        visible={deleteTarget !== null}
        title="Delete Category"
        message={deleteMessage}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!deleting) {
            setDeleteTarget(null);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBanner: {},
  card: {
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowBody: {
    flex: 1,
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowName: {
    flexShrink: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  lockWrap: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
