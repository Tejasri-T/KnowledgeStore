import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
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
import { getRepositories } from '@/data/repositories';
import type { ItemWithDetails } from '@/domain/models';
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import { useLibraryStore } from '@/store/library-store';
import { formatDisplayDateTime } from '@/utils/date';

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
      const record = await getRepositories().items.getById(itemId);
      if (!record) {
        setItem(null);
        setLoadState('not_found');
        return;
      }
      setItem(record);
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

  const handleConfirmDelete = async () => {
    if (!item || deleting) {
      return;
    }
    setDeleting(true);
    try {
      await getRepositories().items.delete(item.id);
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
          <View style={[styles.badgeRow, { gap: spacing.xs }]}>
            <Chip label={item.typeName} size="sm" variant="accent" />
            <Chip label={item.categoryName} size="sm" variant="neutral" />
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

        <View style={[styles.buttonRow, { gap: spacing.sm, paddingTop: spacing.xs }]}>
          <AppButton
            title="Edit"
            variant="secondary"
            icon={
              <Ionicons name="create-outline" size={18} color={colors.text} />
            }
            onPress={handleEdit}
            style={{ flex: 1 }}
          />
          <AppButton
            title="Delete"
            variant="destructive"
            icon={
              <Ionicons
                name="trash-outline"
                size={18}
                color={colors.onDanger}
              />
            }
            onPress={() => setDeleteDialogVisible(true)}
            style={{ flex: 1 }}
          />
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

      <ConfirmDialog
        visible={deleteDialogVisible}
        title="Delete item?"
        message={`This will permanently remove "${item.name}" from your library.`}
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
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  sectionLabel: {
    textTransform: 'uppercase',
    letterSpacing: 0.4,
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
