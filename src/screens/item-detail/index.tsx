import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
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
  EmptyState,
  ErrorState,
  IconButton,
} from '@/components';
import {
  getRepositories,
  type CollectionMembership,
  type CollectionWithCount,
} from '@/data/repositories';
import type { ItemImage, ItemWithDetails } from '@/domain/models';
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import { notifyItemDeleted } from '@/services/embedding';
import { useLibraryStore } from '@/store/library-store';
import { formatDisplayDateTime } from '@/utils/date';
import {
  copyPickedImageToStorage,
  deleteItemImagesDirectory,
  deleteStoredItemImage,
  type StoredItemImageMetadata,
} from '@/utils/item-image-storage';
import { CollectionPickerSheet } from './collection-picker-sheet';
import { ImageViewerModal } from './image-viewer-modal';
import { ItemImagesSection } from './item-images-section';

export type ItemDetailScreenProps = {
  itemId: string;
};

type LoadState = 'loading' | 'ready' | 'not_found' | 'error';

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

export function ItemDetailScreen({ itemId }: ItemDetailScreenProps) {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const dataVersion = useLibraryStore((state) => state.dataVersion);
  const bumpDataVersion = useLibraryStore((state) => state.bumpDataVersion);

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [item, setItem] = useState<ItemWithDetails | null>(null);
  const [itemCollections, setItemCollections] = useState<
    CollectionMembership[]
  >([]);
  const [allCollections, setAllCollections] = useState<CollectionWithCount[]>(
    []
  );
  const [itemImages, setItemImages] = useState<ItemImage[]>([]);
  const [addingImages, setAddingImages] = useState(false);
  const [viewerState, setViewerState] = useState<{
    visible: boolean;
    initialIndex: number;
  }>({ visible: false, initialIndex: 0 });
  const [imagePendingDelete, setImagePendingDelete] =
    useState<ItemImage | null>(null);
  const [deletingImage, setDeletingImage] = useState(false);
  const [collectionPickerVisible, setCollectionPickerVisible] = useState(false);
  const [savingCollections, setSavingCollections] = useState(false);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [infoDialogVisible, setInfoDialogVisible] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const isDeletedRef = useRef(false);

  const loadItem = useCallback(async () => {
    if (isDeletedRef.current) {
      return;
    }
    setErrorMessage(null);
    if (!itemId) {
      setLoadState('not_found');
      return;
    }

    try {
      const repos = getRepositories();
      const [record, assignedCollections, availableCollections, images] =
        await Promise.all([
          repos.items.getById(itemId),
          repos.collections.listForItem(itemId),
          repos.collections.listWithCounts(),
          repos.itemImages.listForItem(itemId),
        ]);
      if (!record) {
        setItem(null);
        setItemCollections([]);
        setItemImages([]);
        setLoadState('not_found');
        return;
      }
      setItem(record);
      setItemCollections(assignedCollections);
      setAllCollections(availableCollections);
      setItemImages(images);
      setLoadState('ready');
    } catch (error: unknown) {
      setErrorMessage(
        getErrorMessage(error, 'Could not load this item from local storage.')
      );
      setLoadState('error');
    }
  }, [itemId]);

  useEffect(() => {
    void loadItem();
  }, [loadItem, dataVersion]);

  const navigateBackSafely = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(drawer)/index');
    }
  };

  const handleOpenUrl = async () => {
    if (!item?.url) {
      return;
    }
    try {
      await Linking.openURL(item.url);
    } catch {
      toast.show({
        message: 'Could not open this link on your device.',
        variant: 'error',
      });
    }
  };

  const handleCopyUrl = async () => {
    if (!item?.url) {
      return;
    }
    try {
      await Clipboard.setStringAsync(item.url);
      toast.show({
        message: 'URL copied to clipboard.',
        variant: 'success',
      });
    } catch {
      toast.show({
        message: 'Could not copy URL.',
        variant: 'error',
      });
    }
  };

  const handleEdit = () => {
    if (!item) {
      return;
    }
    router.push({ pathname: '/item/form', params: { itemId: item.id } });
  };

  const handleOpenCollection = (collectionId: string) => {
    router.push({ pathname: '/collection/[id]', params: { id: collectionId } });
  };

  const handleCreateCollectionInline = async (values: {
    name: string;
    description: string;
  }): Promise<CollectionWithCount> => {
    const created = await getRepositories().collections.create({
      name: values.name,
      description: values.description || null,
    });
    const withCount: CollectionWithCount = { ...created, itemCount: 0 };
    setAllCollections((prev) =>
      [...prev, withCount].sort(
        (a, b) =>
          a.normalizedName.localeCompare(b.normalizedName) ||
          a.id.localeCompare(b.id)
      )
    );
    bumpDataVersion();
    return withCount;
  };

  const handleSaveCollections = async (selectedIds: string[]) => {
    if (!item || savingCollections) {
      return;
    }
    setSavingCollections(true);
    try {
      await getRepositories().collections.setItemCollections(
        item.id,
        selectedIds
      );
      setCollectionPickerVisible(false);
      bumpDataVersion();
      toast.show({
        message: 'Collections updated.',
        variant: 'success',
      });
    } catch (error: unknown) {
      toast.show({
        message: getErrorMessage(error, 'Could not update collections.'),
        variant: 'error',
      });
    } finally {
      setSavingCollections(false);
    }
  };

  const handleAddImages = async () => {
    if (!item || addingImages) {
      return;
    }

    setAddingImages(true);
    const copied: StoredItemImageMetadata[] = [];
    let failedCopyCount = 0;

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        orderedSelection: true,
        quality: 0.9,
      });

      if (result.canceled || result.assets.length === 0) {
        return;
      }

      for (const asset of result.assets) {
        try {
          const stored = await copyPickedImageToStorage(item.id, asset);
          copied.push(stored);
        } catch {
          failedCopyCount += 1;
        }
      }

      if (copied.length === 0) {
        toast.show({
          message: 'Could not save the selected images locally.',
          variant: 'error',
        });
        return;
      }

      let saved: ItemImage[];
      try {
        saved = await getRepositories().itemImages.addMany(item.id, copied);
      } catch (dbError: unknown) {
        for (const entry of copied) {
          deleteStoredItemImage(entry.filePath);
        }
        throw dbError;
      }

      setItemImages((prev) => [...prev, ...saved]);

      const addedLabel =
        saved.length === 1 ? '1 image added.' : `${saved.length} images added.`;
      if (failedCopyCount > 0) {
        const failedLabel =
          failedCopyCount === 1
            ? '1 image could not be saved.'
            : `${failedCopyCount} images could not be saved.`;
        toast.show({
          message: `${addedLabel} ${failedLabel}`,
          variant: 'info',
        });
      } else {
        toast.show({
          message: addedLabel,
          variant: 'success',
        });
      }
    } catch (error: unknown) {
      toast.show({
        message: getErrorMessage(error, 'Could not add images to this item.'),
        variant: 'error',
      });
    } finally {
      setAddingImages(false);
    }
  };

  const handleRequestDeleteImage = (image: ItemImage) => {
    setViewerState((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    setImagePendingDelete(image);
  };

  const handleConfirmDeleteImage = async () => {
    if (!imagePendingDelete || deletingImage) {
      return;
    }
    setDeletingImage(true);
    try {
      const deleted = await getRepositories().itemImages.delete(
        imagePendingDelete.id
      );
      setImagePendingDelete(null);
      if (deleted) {
        deleteStoredItemImage(deleted.filePath);
        setItemImages((prev) => prev.filter((entry) => entry.id !== deleted.id));
        toast.show({ message: 'Image removed.', variant: 'success' });
      }
    } catch (error: unknown) {
      toast.show({
        message: getErrorMessage(error, 'Could not remove image.'),
        variant: 'error',
      });
    } finally {
      setDeletingImage(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!item || deleting) {
      return;
    }
    setDeleting(true);
    try {
      const deleted = await getRepositories().items.delete(item.id);
      if (deleted) {
        deleteItemImagesDirectory(item.id);
        notifyItemDeleted(item.id);
      }
      isDeletedRef.current = true;
      setDeleteDialogVisible(false);
      bumpDataVersion();
      toast.show({ message: 'Item deleted.', variant: 'success' });
      navigateBackSafely();
    } catch (error: unknown) {
      toast.show({
        message: getErrorMessage(error, 'Could not delete item.'),
        variant: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  if (loadState === 'loading') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="small" color={colors.accent} />
        <AppText
          variant="caption"
          color="textMuted"
          style={{ marginTop: spacing.sm }}
        >
          Loading item...
        </AppText>
      </View>
    );
  }

  if (loadState === 'error') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ErrorState
          title="Could not load item"
          message={errorMessage ?? 'Please try again.'}
          retryLabel="Try again"
          onRetry={() => {
            setLoadState('loading');
            void loadItem();
          }}
        />
      </View>
    );
  }

  if (loadState === 'not_found' || !item) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <EmptyState
          icon="document-text-outline"
          title="Item not found"
          description="This item may have been removed from your library."
          actionLabel="Go Back"
          onAction={navigateBackSafely}
        />
      </View>
    );
  }

  const cardStyle = {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderCurve: 'continuous' as const,
    borderWidth: borderWidth.crisp,
    borderColor: colors.borderStrong,
    padding: spacing.lg,
    gap: spacing.sm,
    boxShadow: shadows.card,
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen
        options={{
          title: `${item.name} Details`,
          headerRight: () => (
            <IconButton
              icon="information-circle-outline"
              accessibilityLabel="Item info"
              accessibilityHint="Shows created and last updated timestamps"
              onPress={() => setInfoDialogVisible(true)}
            />
          ),
        }}
      />

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.lg,
          paddingBottom: Math.max(insets.bottom, spacing.xl) + spacing.xl,
          gap: spacing.lg,
        }}
      >
        <View style={{ gap: spacing.sm }}>
          <View style={[styles.badgeHeaderRow, { gap: spacing.sm }]}>
            <View style={[styles.badgeRow, styles.badgeRowFlex, { gap: spacing.xs }]}>
              <Chip label={item.typeName} size="sm" variant="accent" />
              <Chip label={item.categoryName} size="sm" variant="neutral" />
            </View>
            <View style={styles.titleActions}>
              <IconButton
                icon="create-outline"
                accessibilityLabel={`Edit ${item.name}`}
                color={colors.textSecondary}
                onPress={handleEdit}
              />
              <IconButton
                icon="trash-outline"
                accessibilityLabel={`Delete ${item.name}`}
                color={colors.dangerText}
                onPress={() => setDeleteDialogVisible(true)}
              />
            </View>
          </View>
          <AppText variant="title" selectable>
            {item.name}
          </AppText>
        </View>

        {item.description ? (
          <View style={cardStyle}>
            <AppText
              variant="label"
              color="textMuted"
              style={styles.sectionLabel}
            >
              Description
            </AppText>
            <AppText variant="body" color="text" selectable>
              {item.description}
            </AppText>
          </View>
        ) : null}

        {item.url ? (
          <View style={cardStyle}>
            <AppText
              variant="label"
              color="textMuted"
              style={styles.sectionLabel}
            >
              URL / Link
            </AppText>

            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`Open link ${item.url}`}
              onPress={() => void handleOpenUrl()}
              style={({ pressed }) => ({
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <AppText
                variant="bodyMedium"
                color="accentText"
                selectable
                style={styles.urlText}
              >
                {item.url}
              </AppText>
            </Pressable>

            <View style={[styles.buttonRow, { gap: spacing.sm, marginTop: spacing.xs }]}>
              <AppButton
                title="Open URL"
                size="sm"
                icon={
                  <Ionicons
                    name="open-outline"
                    size={16}
                    color={colors.onAccent}
                  />
                }
                onPress={() => void handleOpenUrl()}
                style={{ flex: 1 }}
              />
              <AppButton
                title="Copy URL"
                size="sm"
                variant="secondary"
                icon={
                  <Ionicons
                    name="copy-outline"
                    size={16}
                    color={colors.text}
                  />
                }
                onPress={() => void handleCopyUrl()}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        ) : null}

        {item.keywords.length > 0 ? (
          <View style={cardStyle}>
            <AppText
              variant="label"
              color="textMuted"
              style={styles.sectionLabel}
            >
              Keywords
            </AppText>
            <View style={[styles.badgeRow, { gap: spacing.xs }]}>
              {item.keywords.map((keyword) => (
                <Chip
                  key={keyword.id}
                  label={keyword.name}
                  size="sm"
                  variant="neutral"
                />
              ))}
            </View>
          </View>
        ) : null}

        <ItemImagesSection
          images={itemImages}
          adding={addingImages}
          onAddImages={() => void handleAddImages()}
          onPressImage={(index) =>
            setViewerState({ visible: true, initialIndex: index })
          }
          onRequestDeleteImage={handleRequestDeleteImage}
        />

        <View style={cardStyle}>
          <View style={styles.collectionHeaderRow}>
            <AppText
              variant="label"
              color="textMuted"
              style={styles.sectionLabel}
            >
              Collections
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                itemCollections.length > 0
                  ? 'Manage collections for this item'
                  : 'Add item to collection'
              }
              hitSlop={10}
              onPress={() => setCollectionPickerVisible(true)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Ionicons
                name={
                  itemCollections.length > 0
                    ? 'create-outline'
                    : 'add-circle-outline'
                }
                size={16}
                color={colors.accentText}
                accessible={false}
              />
              <AppText variant="label" color="accentText">
                {itemCollections.length > 0 ? 'Manage' : 'Add to Collection'}
              </AppText>
            </Pressable>
          </View>

          {itemCollections.length > 0 ? (
            <View style={[styles.badgeRow, { gap: spacing.xs }]}>
              {itemCollections.map((collection) => (
                <Chip
                  key={collection.id}
                  label={collection.name}
                  size="sm"
                  variant="accent"
                  onPress={() => handleOpenCollection(collection.id)}
                />
              ))}
            </View>
          ) : (
            <AppText variant="caption" color="textMuted">
              Not in any collection yet.
            </AppText>
          )}
        </View>
      </ScrollView>

      <Modal
        visible={infoDialogVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setInfoDialogVisible(false)}
      >
        <View
          style={[
            styles.modalBackdrop,
            { padding: spacing.xl, backgroundColor: colors.overlay },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss item info"
            onPress={() => setInfoDialogVisible(false)}
            style={StyleSheet.absoluteFill}
          />

          <View
            accessibilityViewIsModal
            style={[
              styles.infoCard,
              {
                backgroundColor: colors.surfaceElevated,
                borderRadius: radius.lg,
                borderCurve: 'continuous',
                borderWidth: borderWidth.crisp,
                borderColor: colors.borderStrong,
                padding: spacing.xl,
                gap: spacing.md,
                boxShadow: shadows.overlay,
              },
            ]}
          >
            <View style={styles.infoHeader}>
              <Ionicons
                name="information-circle-outline"
                size={22}
                color={colors.accentText}
                accessible={false}
              />
              <AppText variant="heading" style={{ flex: 1 }}>
                Item Info
              </AppText>
            </View>

            <View
              style={[
                styles.metaCard,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderRadius: radius.md,
                  borderCurve: 'continuous',
                  borderWidth: borderWidth.hairline,
                  borderColor: colors.border,
                  padding: spacing.md,
                  gap: spacing.sm,
                },
              ]}
            >
              <View style={styles.metaRow}>
                <AppText variant="caption" color="textMuted">
                  Name
                </AppText>
                <AppText
                  variant="caption"
                  color="text"
                  numberOfLines={2}
                  selectable
                  style={{ flexShrink: 1, textAlign: 'right' }}
                >
                  {item.name}
                </AppText>
              </View>
              <View style={styles.metaRow}>
                <AppText variant="caption" color="textMuted">
                  Created
                </AppText>
                <AppText variant="caption" color="text" selectable>
                  {formatDisplayDateTime(item.createdAt)}
                </AppText>
              </View>
              <View style={styles.metaRow}>
                <AppText variant="caption" color="textMuted">
                  Last updated
                </AppText>
                <AppText variant="caption" color="text" selectable>
                  {formatDisplayDateTime(item.updatedAt)}
                </AppText>
              </View>
              <View style={styles.metaRow}>
                <AppText variant="caption" color="textMuted">
                  Category
                </AppText>
                <AppText
                  variant="caption"
                  color="text"
                  numberOfLines={1}
                  style={{ flexShrink: 1, textAlign: 'right' }}
                >
                  {item.categoryName}
                </AppText>
              </View>
              <View style={styles.metaRow}>
                <AppText variant="caption" color="textMuted">
                  Type
                </AppText>
                <AppText
                  variant="caption"
                  color="text"
                  numberOfLines={1}
                  style={{ flexShrink: 1, textAlign: 'right' }}
                >
                  {item.typeName}
                </AppText>
              </View>
            </View>

            <AppButton
              title="Close"
              variant="secondary"
              onPress={() => setInfoDialogVisible(false)}
            />
          </View>
        </View>
      </Modal>

      <CollectionPickerSheet
        visible={collectionPickerVisible}
        collections={allCollections}
        initialSelectedIds={itemCollections.map((c) => c.id)}
        saving={savingCollections}
        onSave={(ids) => void handleSaveCollections(ids)}
        onCreateCollection={handleCreateCollectionInline}
        onClose={() => {
          if (!savingCollections) {
            setCollectionPickerVisible(false);
          }
        }}
      />

      <ImageViewerModal
        visible={viewerState.visible}
        images={itemImages}
        initialIndex={viewerState.initialIndex}
        onClose={() => setViewerState((prev) => ({ ...prev, visible: false }))}
        onRequestDeleteImage={handleRequestDeleteImage}
      />

      <ConfirmDialog
        visible={imagePendingDelete !== null}
        title="Remove image?"
        message="This will permanently remove this image from this item."
        confirmLabel="Remove"
        destructive
        loading={deletingImage}
        onCancel={() => {
          if (!deletingImage) {
            setImagePendingDelete(null);
          }
        }}
        onConfirm={() => void handleConfirmDeleteImage()}
      />

      <ConfirmDialog
        visible={deleteDialogVisible}
        title="Delete item?"
        message={
          itemCollections.length > 0
            ? `This will permanently remove "${item.name}" from your library and remove it from ${itemCollections.length} ${itemCollections.length === 1 ? 'collection' : 'collections'}.`
            : `This will permanently remove "${item.name}" from your library.`
        }
        confirmLabel="Delete"
        destructive
        loading={deleting}
        onCancel={() => setDeleteDialogVisible(false)}
        onConfirm={() => void handleConfirmDelete()}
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
  badgeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  badgeRowFlex: {
    flex: 1,
  },
  titleActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionLabel: {
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  collectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  urlText: {
    textDecorationLine: 'underline',
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaCard: {},
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  infoCard: {
    width: '100%',
    maxWidth: 380,
  },
  infoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
