import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton, AppInput, AppText, IconButton } from '@/components';
import type { CollectionWithCount } from '@/data/repositories';
import { useTheme } from '@/hooks/use-theme';
import { ClassificationFormDialog } from '@/screens/settings/classification-form-dialog';

export type CollectionPickerSheetProps = {
  visible: boolean;
  collections: readonly CollectionWithCount[];
  initialSelectedIds: readonly string[];
  saving?: boolean;
  onSave: (collectionIds: string[]) => void;
  onCreateCollection: (values: {
    name: string;
    description: string;
  }) => Promise<CollectionWithCount>;
  onClose: () => void;
};

/**
 * Searchable multi-select bottom sheet for assigning an item to one or more
 * collections. Includes an inline "+ New Collection" flow so users never need
 * to leave Item Detail.
 */
export function CollectionPickerSheet({
  visible,
  collections,
  initialSelectedIds,
  saving = false,
  onSave,
  onCreateCollection,
  onClose,
}: CollectionPickerSheetProps) {
  const { borderWidth, colors, radius, shadows, spacing, touchTarget } =
    useTheme();
  const insets = useSafeAreaInsets();

  const [searchText, setSearchText] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([
    ...initialSelectedIds,
  ]);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const [createVisible, setCreateVisible] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (visible) {
      setSelectedIds([...initialSelectedIds]);
      setSearchText('');
      setCreateVisible(false);
      setCreateError(null);
    } else {
      setKeyboardVisible(false);
      setCreateVisible(false);
      setCreateError(null);
    }
  }, [visible, initialSelectedIds]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filteredCollections = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    if (query.length === 0) {
      return collections;
    }
    return collections.filter((col) => col.normalizedName.includes(query));
  }, [collections, searchText]);

  const handleToggle = (collectionId: string) => {
    if (saving) {
      return;
    }
    setSelectedIds((prev) =>
      prev.includes(collectionId)
        ? prev.filter((id) => id !== collectionId)
        : [...prev, collectionId]
    );
  };

  const handleSubmitCreate = async (values: {
    name: string;
    description: string;
  }) => {
    setCreating(true);
    setCreateError(null);
    try {
      const created = await onCreateCollection(values);
      setSelectedIds((prev) =>
        prev.includes(created.id) ? prev : [...prev, created.id]
      );
      setCreateVisible(false);
    } catch (error: unknown) {
      setCreateError(
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : 'Could not create collection. Please try again.'
      );
    } finally {
      setCreating(false);
    }
  };

  const saveLabel =
    selectedIds.length === 0
      ? 'Save'
      : `Save (${selectedIds.length})`;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={() => {
        if (!saving && !createVisible) {
          onClose();
        }
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close collection picker"
          disabled={saving}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />

        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              maxHeight: keyboardVisible ? '92%' : '80%',
              backgroundColor: colors.surfaceElevated,
              borderTopLeftRadius: radius.xl,
              borderTopRightRadius: radius.xl,
              borderCurve: 'continuous',
              borderWidth: borderWidth.crisp,
              borderBottomWidth: 0,
              borderColor: colors.borderStrong,
              paddingBottom: keyboardVisible
                ? spacing.sm
                : Math.max(insets.bottom, spacing.lg),
              boxShadow: shadows.overlay,
            },
          ]}
        >
          <View
            style={[
              styles.header,
              {
                paddingHorizontal: spacing.lg,
                paddingVertical: spacing.md,
                borderBottomWidth: borderWidth.hairline,
                borderBottomColor: colors.border,
              },
            ]}
          >
            <View style={styles.headerTitleGroup}>
              <AppText variant="heading">Manage Collections</AppText>
              <AppText variant="caption" color="textMuted">
                {selectedIds.length === 0
                  ? `${collections.length} available`
                  : `${selectedIds.length} of ${collections.length} selected`}
              </AppText>
            </View>
            <IconButton
              icon="close"
              accessibilityLabel="Close collection picker"
              disabled={saving}
              onPress={onClose}
            />
          </View>

          <View
            style={{
              paddingHorizontal: spacing.lg,
              paddingTop: spacing.md,
              paddingBottom: spacing.sm,
              gap: spacing.sm,
              borderBottomWidth: borderWidth.hairline,
              borderBottomColor: colors.border,
            }}
          >
            <AppInput
              value={searchText}
              onChangeText={setSearchText}
              placeholder="Search collections..."
              accessibilityLabel="Search collections"
              autoCapitalize="none"
              autoCorrect={false}
              leftSlot={
                <Ionicons
                  name="search-outline"
                  size={18}
                  color={colors.textMuted}
                  accessible={false}
                />
              }
              rightSlot={
                searchText.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear collection search"
                    hitSlop={13}
                    onPress={() => setSearchText('')}
                    style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
                  >
                    <Ionicons
                      name="close-circle"
                      size={18}
                      color={colors.textMuted}
                      accessible={false}
                    />
                  </Pressable>
                ) : null
              }
            />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Create a new collection"
              disabled={saving}
              onPress={() => {
                setCreateError(null);
                setCreateVisible(true);
              }}
              style={({ pressed }) => [
                styles.newRow,
                {
                  minHeight: touchTarget.min - 4,
                  gap: spacing.xs,
                  opacity: pressed ? 0.6 : 1,
                },
              ]}
            >
              <Ionicons
                name="add-circle-outline"
                size={20}
                color={colors.accentText}
                accessible={false}
              />
              <AppText variant="label" color="accentText">
                New Collection
              </AppText>
            </Pressable>
          </View>

          <FlatList
            data={filteredCollections}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            style={styles.list}
            contentContainerStyle={{
              paddingVertical: spacing.sm,
              paddingHorizontal: spacing.md,
              gap: spacing.xs,
            }}
            ListEmptyComponent={
              <AppText
                variant="body"
                color="textMuted"
                align="center"
                style={{ paddingVertical: spacing.xl }}
              >
                {collections.length === 0
                  ? 'No collections yet. Tap "New Collection" above to create one.'
                  : `No collections match "${searchText.trim()}".`}
              </AppText>
            }
            renderItem={({ item }) => {
              const selected = selectedSet.has(item.id);
              const countLabel =
                item.itemCount === 1 ? '1 item' : `${item.itemCount} items`;

              return (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={`${item.name}, ${countLabel}`}
                  accessibilityState={{ checked: selected, disabled: saving }}
                  disabled={saving}
                  onPress={() => handleToggle(item.id)}
                  style={({ pressed }) => [
                    styles.optionRow,
                    {
                      minHeight: touchTarget.min,
                      paddingHorizontal: spacing.md,
                      paddingVertical: spacing.sm,
                      borderRadius: radius.md,
                      borderCurve: 'continuous',
                      backgroundColor: selected
                        ? colors.accentSoft
                        : pressed
                          ? colors.surfaceSubtle
                          : 'transparent',
                      borderWidth: selected ? borderWidth.crisp : 0,
                      borderColor: selected
                        ? colors.borderStrong
                        : 'transparent',
                    },
                  ]}
                >
                  <Ionicons
                    name={selected ? 'checkbox' : 'square-outline'}
                    size={20}
                    color={selected ? colors.accentText : colors.textSecondary}
                    accessible={false}
                  />
                  <View style={styles.optionTextBlock}>
                    <AppText
                      variant={selected ? 'label' : 'bodyMedium'}
                      color={selected ? 'accentText' : 'text'}
                      numberOfLines={1}
                    >
                      {item.name}
                    </AppText>
                    <AppText variant="caption" color="textMuted">
                      {countLabel}
                    </AppText>
                  </View>
                </Pressable>
              );
            }}
          />

          <View
            style={[
              styles.footer,
              {
                paddingHorizontal: spacing.lg,
                paddingTop: spacing.md,
                borderTopWidth: borderWidth.hairline,
                borderTopColor: colors.border,
                gap: spacing.sm,
              },
            ]}
          >
            <AppButton
              title="Cancel"
              variant="secondary"
              disabled={saving}
              onPress={onClose}
              style={styles.flexOne}
            />
            <AppButton
              title={saveLabel}
              variant="primary"
              loading={saving}
              onPress={() => onSave(selectedIds)}
              style={styles.flexOne}
            />
          </View>
        </View>
      </KeyboardAvoidingView>

      <ClassificationFormDialog
        visible={createVisible}
        title="New Collection"
        subtitle="Names must be unique (case-insensitive)."
        nameLabel="Collection name"
        namePlaceholder="e.g. Weekend Watchlist"
        showDescription
        confirmLabel="Create"
        saving={creating}
        error={createError}
        onClearError={() => setCreateError(null)}
        onSubmit={(values) => void handleSubmitCreate(values)}
        onCancel={() => {
          if (!creating) {
            setCreateVisible(false);
            setCreateError(null);
          }
        }}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTitleGroup: {
    flex: 1,
    gap: 2,
  },
  newRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  optionTextBlock: {
    flex: 1,
    gap: 1,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flexOne: {
    flex: 1,
  },
});
