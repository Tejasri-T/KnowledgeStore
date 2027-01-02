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
import { getRepositories, type TypeWithCount } from '@/data/repositories';
import { OTHER_TYPE_ID } from '@/domain/models';
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import { useLibraryStore } from '@/store/library-store';
import { ClassificationFormDialog } from './classification-form-dialog';

type DialogState =
  | { mode: 'closed' }
  | { mode: 'create' }
  | { mode: 'edit'; itemType: TypeWithCount };

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

function formatItemCount(count: number): string {
  return count === 1 ? '1 item' : `${count} items`;
}

type TypeRowProps = {
  itemType: TypeWithCount;
  isLast?: boolean;
  onEdit: (itemType: TypeWithCount) => void;
  onDelete: (itemType: TypeWithCount) => void;
};

function TypeRow({ itemType, isLast = false, onEdit, onDelete }: TypeRowProps) {
  const { borderWidth, colors, spacing } = useTheme();
  const isProtected = itemType.isFallback || itemType.id === OTHER_TYPE_ID;

  const badgeLabel = isProtected
    ? 'Protected'
    : itemType.isPredefined
      ? 'Predefined'
      : 'Custom';

  return (
    <View
      style={[
        styles.row,
        {
          paddingLeft: spacing.lg,
          paddingRight: spacing.sm,
          paddingVertical: spacing.md,
          borderBottomWidth: isLast ? 0 : borderWidth.hairline,
          borderBottomColor: colors.border,
          backgroundColor: colors.surface,
          gap: spacing.sm,
        },
      ]}
    >
      <Ionicons
        name={isProtected ? 'shield-checkmark-outline' : 'pricetag-outline'}
        size={18}
        color={isProtected ? colors.accentText : colors.textSecondary}
        accessible={false}
      />

      <View style={styles.rowBody}>
        <View style={styles.titleRow}>
          <AppText variant="bodyMedium" numberOfLines={1} style={styles.rowName}>
            {itemType.name}
          </AppText>
          <Chip
            label={badgeLabel}
            size="sm"
            variant={isProtected ? 'accent' : 'neutral'}
          />
        </View>
        <AppText variant="caption" color="textMuted">
          {formatItemCount(itemType.itemCount)}
        </AppText>
      </View>

      {isProtected ? (
        <View style={styles.lockWrap}>
          <Ionicons
            name="lock-closed-outline"
            size={18}
            color={colors.textMuted}
            accessibilityLabel="Protected fallback type"
          />
        </View>
      ) : (
        <View style={styles.actions}>
          <IconButton
            icon="create-outline"
            accessibilityLabel={`Rename type ${itemType.name}`}
            color={colors.textSecondary}
            onPress={() => onEdit(itemType)}
          />
          <IconButton
            icon="trash-outline"
            accessibilityLabel={`Delete type ${itemType.name}`}
            color={colors.dangerText}
            onPress={() => onDelete(itemType)}
          />
        </View>
      )}
    </View>
  );
}

export function ManageTypesScreen() {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const bumpDataVersion = useLibraryStore((state) => state.bumpDataVersion);
  const dataVersion = useLibraryStore((state) => state.dataVersion);

  const [types, setTypes] = useState<TypeWithCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [dialogState, setDialogState] = useState<DialogState>({ mode: 'closed' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<TypeWithCount | null>(null);
  const [deleting, setDeleting] = useState(false);
  const hasLoadedRef = useRef(false);

  const loadTypes = useCallback(async (showSpinner = false) => {
    if (showSpinner) {
      setLoading(true);
    }
    try {
      const rows = await getRepositories().types.listWithCounts();
      hasLoadedRef.current = true;
      setTypes(rows);
      setLoadError(null);
    } catch (error: unknown) {
      setLoadError(getErrorMessage(error, 'Could not load types.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTypes(!hasLoadedRef.current);
  }, [loadTypes, dataVersion]);

  const { manageableTypes, otherType } = useMemo(() => {
    const regular: TypeWithCount[] = [];
    let fallback: TypeWithCount | null = null;

    for (const itemType of types) {
      if (itemType.id === OTHER_TYPE_ID) {
        fallback = itemType;
      } else {
        regular.push(itemType);
      }
    }

    return {
      manageableTypes: regular,
      otherType: fallback,
    };
  }, [types]);

  const handleOpenCreate = () => {
    setFormError(null);
    setDialogState({ mode: 'create' });
  };

  const handleOpenEdit = (itemType: TypeWithCount) => {
    setFormError(null);
    setDialogState({ mode: 'edit', itemType });
  };

  const handleCloseDialog = () => {
    if (!saving) {
      setDialogState({ mode: 'closed' });
      setFormError(null);
    }
  };

  const handleSubmitDialog = async (values: { name: string }) => {
    if (dialogState.mode === 'closed') {
      return;
    }

    setSaving(true);
    setFormError(null);

    try {
      const repos = getRepositories();
      if (dialogState.mode === 'create') {
        const created = await repos.types.create({ name: values.name });
        toast.show({
          message: `Added type "${created.name}".`,
          variant: 'success',
        });
      } else {
        const updated = await repos.types.rename(
          dialogState.itemType.id,
          values.name
        );
        toast.show({
          message: `Updated type "${updated.name}".`,
          variant: 'success',
        });
      }

      setDialogState({ mode: 'closed' });
      bumpDataVersion();
    } catch (error: unknown) {
      setFormError(
        getErrorMessage(error, 'Could not save type. Please try again.')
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
      const result = await getRepositories().types.delete(deleteTarget.id);

      const store = useLibraryStore.getState();
      if (store.filters.typeIds.includes(deleteTarget.id)) {
        store.removeFilter('type', deleteTarget.id);
      }
      store.pruneFilterEntityId('type', deleteTarget.id);

      const movedNote =
        result.reassignedItemCount > 0
          ? ` (${result.reassignedItemCount} ${result.reassignedItemCount === 1 ? 'item' : 'items'} moved to Other)`
          : '';
      toast.show({
        message: `Deleted "${deleteTarget.name}"${movedNote}.`,
        variant: 'success',
      });

      setDeleteTarget(null);
      bumpDataVersion();
    } catch (error: unknown) {
      toast.show({
        message: getErrorMessage(error, 'Could not delete type.'),
        variant: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  const deleteMessage = deleteTarget
    ? deleteTarget.itemCount > 0
      ? `Delete "${deleteTarget.name}"? ${formatItemCount(deleteTarget.itemCount)} currently using this type will be reassigned to "Other".`
      : `Delete "${deleteTarget.name}"? No items are currently using this type.`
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
          Loading types...
        </AppText>
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ErrorState
          title="Could not load types"
          message={loadError}
          retryLabel="Retry"
          onRetry={() => void loadTypes(true)}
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
              {types.length} {types.length === 1 ? 'type' : 'types'}
            </AppText>
            <AppText variant="caption" color="textMuted">
              Types describe the format of an item independently of its
              category. Deleting any type reassigns its items to Other.
            </AppText>
          </View>
          <AppButton
            title="Add Type"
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

        {manageableTypes.length > 0 ? (
          <View style={{ gap: spacing.xs }}>
            <AppText
              variant="micro"
              color="textMuted"
              style={{
                paddingHorizontal: spacing.xs,
                textTransform: 'uppercase',
              }}
            >
              Item Types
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
              {manageableTypes.map((itemType, index) => (
                <TypeRow
                  key={itemType.id}
                  itemType={itemType}
                  isLast={index === manageableTypes.length - 1}
                  onEdit={handleOpenEdit}
                  onDelete={setDeleteTarget}
                />
              ))}
            </View>
          </View>
        ) : null}

        {otherType ? (
          <View style={{ gap: spacing.xs }}>
            <AppText
              variant="micro"
              color="textMuted"
              style={{
                paddingHorizontal: spacing.xs,
                textTransform: 'uppercase',
              }}
            >
              Fallback Type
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
              <TypeRow
                itemType={otherType}
                isLast
                onEdit={handleOpenEdit}
                onDelete={setDeleteTarget}
              />
            </View>
          </View>
        ) : null}
      </ScrollView>

      <ClassificationFormDialog
        visible={dialogState.mode !== 'closed'}
        title={dialogState.mode === 'create' ? 'Add Type' : 'Edit Type'}
        subtitle="Names must be unique (case-insensitive)."
        nameLabel="Type name"
        namePlaceholder="e.g. Podcast, Book, Recipe"
        initialName={dialogState.mode === 'edit' ? dialogState.itemType.name : ''}
        confirmLabel={dialogState.mode === 'create' ? 'Add' : 'Save'}
        saving={saving}
        error={formError}
        onClearError={() => setFormError(null)}
        onSubmit={(values) => void handleSubmitDialog(values)}
        onCancel={handleCloseDialog}
      />

      <ConfirmDialog
        visible={deleteTarget !== null}
        title="Delete Type"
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
