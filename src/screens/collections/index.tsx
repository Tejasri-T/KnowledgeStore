import { router, useFocusEffect, useNavigation } from 'expo-router';
import type { DrawerNavigationProp } from 'expo-router/drawer';
import type { ParamListBase } from 'expo-router/react-navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  StyleSheet,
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
import { getRepositories, type CollectionWithCount } from '@/data/repositories';
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import { ClassificationFormDialog } from '@/screens/settings/classification-form-dialog';
import { useLibraryStore } from '@/store/library-store';
import { CollectionCard } from './collection-card';

type DialogState =
  | { mode: 'closed' }
  | { mode: 'create' }
  | { mode: 'edit'; collection: CollectionWithCount };

type LoadStatus = 'loading' | 'ready' | 'error';

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

export function CollectionsScreen() {
  const { borderWidth, colors, spacing, touchTarget } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const navigation = useNavigation<DrawerNavigationProp<ParamListBase>>();

  const dataVersion = useLibraryStore((state) => state.dataVersion);
  const bumpDataVersion = useLibraryStore((state) => state.bumpDataVersion);
  const deleteCollectionFilters = useLibraryStore(
    (state) => state.deleteCollectionFilters
  );

  const [collections, setCollections] = useState<CollectionWithCount[]>([]);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [dialogState, setDialogState] = useState<DialogState>({ mode: 'closed' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] =
    useState<CollectionWithCount | null>(null);
  const [deleting, setDeleting] = useState(false);

  const hasLoadedRef = useRef(false);

  const loadCollections = useCallback(async (showSpinner = false) => {
    if (showSpinner) {
      setStatus('loading');
    }
    try {
      const rows = await getRepositories().collections.listWithCounts();
      hasLoadedRef.current = true;
      setCollections(rows);
      setErrorMessage(null);
      setStatus('ready');
    } catch (error: unknown) {
      setErrorMessage(getErrorMessage(error, 'Could not load collections.'));
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void loadCollections(!hasLoadedRef.current);
  }, [loadCollections, dataVersion]);

  useFocusEffect(
    useCallback(() => {
      if (hasLoadedRef.current) {
        void loadCollections(false);
      }
    }, [loadCollections])
  );

  const handleOpenCollection = useCallback((collection: CollectionWithCount) => {
    router.push({ pathname: '/collection/[id]', params: { id: collection.id } });
  }, []);

  const handleOpenCreate = useCallback(() => {
    setFormError(null);
    setDialogState({ mode: 'create' });
  }, []);

  const handleOpenEdit = useCallback((collection: CollectionWithCount) => {
    setFormError(null);
    setDialogState({ mode: 'edit', collection });
  }, []);

  const handleCloseDialog = useCallback(() => {
    if (!saving) {
      setDialogState({ mode: 'closed' });
      setFormError(null);
    }
  }, [saving]);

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
        const created = await repos.collections.create({
          name: values.name,
          description: values.description || null,
        });
        toast.show({
          message: `Created collection "${created.name}".`,
          variant: 'success',
        });
      } else {
        const updated = await repos.collections.update(
          dialogState.collection.id,
          {
            name: values.name,
            description: values.description || null,
          }
        );
        toast.show({
          message: `Updated collection "${updated.name}".`,
          variant: 'success',
        });
      }

      setDialogState({ mode: 'closed' });
      bumpDataVersion();
    } catch (error: unknown) {
      setFormError(
        getErrorMessage(error, 'Could not save collection. Please try again.')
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
      await getRepositories().collections.delete(deleteTarget.id);
      deleteCollectionFilters(deleteTarget.id);
      toast.show({
        message: `Deleted "${deleteTarget.name}". Saved items were kept.`,
        variant: 'success',
      });
      setDeleteTarget(null);
      bumpDataVersion();
    } catch (error: unknown) {
      toast.show({
        message: getErrorMessage(error, 'Could not delete collection.'),
        variant: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  const renderItem = useCallback(
    ({ item }: { item: CollectionWithCount }) => (
      <CollectionCard
        collection={item}
        onPress={handleOpenCollection}
        onEdit={handleOpenEdit}
        onDelete={setDeleteTarget}
      />
    ),
    [handleOpenCollection, handleOpenEdit]
  );

  const keyExtractor = useCallback((item: CollectionWithCount) => item.id, []);

  const ItemSeparator = useCallback(
    () => <View style={{ height: spacing.sm }} />,
    [spacing.sm]
  );

  const listBottomPadding =
    Math.max(insets.bottom, spacing.lg) + touchTarget.fab + spacing.xl;

  const deleteMessage = deleteTarget
    ? `Delete "${deleteTarget.name}"? Deleting this collection will remove its item links, but your saved items will remain in your library.`
    : '';

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + spacing.xs,
            paddingHorizontal: spacing.sm,
            paddingBottom: spacing.xs,
            backgroundColor: colors.surface,
            borderBottomWidth: borderWidth.hairline,
            borderBottomColor: colors.border,
            gap: spacing.xs,
          },
        ]}
      >
        <IconButton
          icon="menu-outline"
          accessibilityLabel="Open navigation drawer"
          onPress={() => navigation.openDrawer()}
        />
        <AppText
          variant="heading"
          numberOfLines={1}
          style={{ flex: 1, marginHorizontal: spacing.xs }}
        >
          Collections
        </AppText>
      </View>

      {status === 'loading' && !hasLoadedRef.current ? (
        <View style={styles.centered}>
          <ActivityIndicator size="small" color={colors.accent} />
          <AppText
            variant="caption"
            color="textMuted"
            style={{ marginTop: spacing.sm }}
          >
            Loading collections...
          </AppText>
        </View>
      ) : status === 'error' ? (
        <View style={styles.centered}>
          <ErrorState
            title="Could not load collections"
            message={errorMessage ?? 'Please try again.'}
            retryLabel="Try again"
            onRetry={() => void loadCollections(true)}
          />
        </View>
      ) : (
        <FlatList
          data={collections}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          ItemSeparatorComponent={ItemSeparator}
          removeClippedSubviews={Platform.OS === 'android'}
          contentContainerStyle={[
            collections.length === 0 ? styles.emptyListContent : undefined,
            {
              paddingHorizontal: spacing.lg,
              paddingTop: spacing.md,
              paddingBottom: listBottomPadding,
            },
          ]}
          ListHeaderComponent={
            collections.length > 0 ? (
              <View style={{ marginBottom: spacing.sm }}>
                <AppText variant="caption" color="textMuted">
                  {collections.length === 1
                    ? '1 collection'
                    : `${collections.length} collections`}
                </AppText>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyState
              icon="layers-outline"
              title="No collections yet"
              description="Group saved items into custom lists like Weekend Watchlist, Games to Try, or Career Resources."
              actionLabel="Create Collection"
              onAction={handleOpenCreate}
            />
          }
        />
      )}

      <Fab
        accessibilityLabel="Create collection"
        accessibilityHint="Opens the create collection dialog"
        onPress={handleOpenCreate}
      />

      <ClassificationFormDialog
        visible={dialogState.mode !== 'closed'}
        title={
          dialogState.mode === 'create'
            ? 'New Collection'
            : 'Edit Collection'
        }
        subtitle="Names must be unique (case-insensitive)."
        nameLabel="Collection name"
        namePlaceholder="e.g. Weekend Watchlist, Career Resources"
        initialName={
          dialogState.mode === 'edit' ? dialogState.collection.name : ''
        }
        showDescription
        initialDescription={
          dialogState.mode === 'edit'
            ? dialogState.collection.description ?? ''
            : ''
        }
        confirmLabel={dialogState.mode === 'create' ? 'Create' : 'Save'}
        saving={saving}
        error={formError}
        onClearError={() => setFormError(null)}
        onSubmit={(values) => void handleSubmitDialog(values)}
        onCancel={handleCloseDialog}
      />

      <ConfirmDialog
        visible={deleteTarget !== null}
        title="Delete Collection"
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
  header: {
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
