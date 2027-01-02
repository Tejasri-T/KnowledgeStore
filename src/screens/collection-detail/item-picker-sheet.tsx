import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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

import {
  AppButton,
  AppInput,
  AppText,
  Chip,
  IconButton,
} from '@/components';
import { getRepositories } from '@/data/repositories';
import type { ItemWithDetails } from '@/domain/models';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useTheme } from '@/hooks/use-theme';
import { hasSearchText } from '@/utils/fts';

export type ItemPickerSheetProps = {
  visible: boolean;
  collectionName: string;
  existingItemIds: readonly string[];
  saving?: boolean;
  onAddItems: (itemIds: string[]) => void;
  onClose: () => void;
};

/**
 * Searchable **add-only** multi-select bottom sheet for adding existing library items
 * into a collection. Existing members are marked as "Already included" and locked so
 * they cannot be accidentally removed from inside the add picker.
 */
export function ItemPickerSheet({
  visible,
  collectionName,
  existingItemIds,
  saving = false,
  onAddItems,
  onClose,
}: ItemPickerSheetProps) {
  const { borderWidth, colors, radius, shadows, spacing, touchTarget } =
    useTheme();
  const insets = useSafeAreaInsets();

  const [searchText, setSearchText] = useState('');
  const debouncedSearch = useDebouncedValue(searchText, 200);
  const effectiveSearch = hasSearchText(searchText) ? debouncedSearch : '';

  const [items, setItems] = useState<ItemWithDetails[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const requestIdRef = useRef(0);

  const existingSet = useMemo(
    () => new Set(existingItemIds),
    [existingItemIds]
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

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
    if (!visible) {
      setSearchText('');
      setSelectedIds([]);
      setLoadError(null);
      setKeyboardVisible(false);
    }
  }, [visible]);

  const loadItems = useCallback(async () => {
    if (!visible) {
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setLoading(true);
    setLoadError(null);

    try {
      const rows = await getRepositories().items.query({
        search: effectiveSearch,
      });
      if (requestIdRef.current !== requestId) {
        return;
      }
      setItems(rows);
    } catch (error: unknown) {
      if (requestIdRef.current !== requestId) {
        return;
      }
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Could not load saved items.'
      );
    } finally {
      if (requestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  }, [visible, effectiveSearch]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const handleToggleItem = useCallback(
    (itemId: string) => {
      if (existingSet.has(itemId) || saving) {
        return;
      }
      setSelectedIds((prev) =>
        prev.includes(itemId)
          ? prev.filter((id) => id !== itemId)
          : [...prev, itemId]
      );
    },
    [existingSet, saving]
  );

  const handleSubmit = () => {
    if (selectedIds.length === 0 || saving) {
      return;
    }
    onAddItems(selectedIds);
  };

  const addButtonTitle =
    selectedIds.length === 0
      ? 'Select Items'
      : selectedIds.length === 1
        ? 'Add 1 Item'
        : `Add ${selectedIds.length} Items`;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={() => {
        if (!saving) {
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
          accessibilityLabel="Close add items sheet"
          disabled={saving}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />

        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              maxHeight: keyboardVisible ? '92%' : '82%',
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
              <AppText variant="heading">Add Items</AppText>
              <AppText variant="caption" color="textMuted" numberOfLines={1}>
                {collectionName}
              </AppText>
            </View>
            <IconButton
              icon="close"
              accessibilityLabel="Close add items sheet"
              disabled={saving}
              onPress={onClose}
            />
          </View>

          <View
            style={{
              paddingHorizontal: spacing.lg,
              paddingTop: spacing.md,
              paddingBottom: spacing.sm,
              borderBottomWidth: borderWidth.hairline,
              borderBottomColor: colors.border,
            }}
          >
            <AppInput
              value={searchText}
              onChangeText={setSearchText}
              placeholder="Search your library..."
              accessibilityLabel="Search library items to add"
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
                    accessibilityLabel="Clear search"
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
          </View>

          {loading && items.length === 0 ? (
            <View style={styles.centeredState}>
              <ActivityIndicator size="small" color={colors.accent} />
            </View>
          ) : loadError ? (
            <View style={[styles.centeredState, { padding: spacing.lg, gap: spacing.sm }]}>
              <AppText variant="caption" color="dangerText" align="center">
                {loadError}
              </AppText>
              <AppButton
                title="Retry"
                variant="secondary"
                size="sm"
                onPress={() => void loadItems()}
              />
            </View>
          ) : (
            <FlatList
              data={items}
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
                  {hasSearchText(searchText)
                    ? `No items match "${searchText.trim()}".`
                    : 'No saved items in your library yet.'}
                </AppText>
              }
              renderItem={({ item }) => {
                const alreadyIncluded = existingSet.has(item.id);
                const selected = !alreadyIncluded && selectedSet.has(item.id);

                return (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityLabel={
                      alreadyIncluded
                        ? `${item.name}, already included`
                        : item.name
                    }
                    accessibilityState={{
                      checked: alreadyIncluded || selected,
                      disabled: alreadyIncluded || saving,
                    }}
                    disabled={alreadyIncluded || saving}
                    onPress={() => handleToggleItem(item.id)}
                    style={({ pressed }) => [
                      styles.optionRow,
                      {
                        minHeight: touchTarget.min + 8,
                        paddingHorizontal: spacing.md,
                        paddingVertical: spacing.sm,
                        borderRadius: radius.md,
                        borderCurve: 'continuous',
                        backgroundColor: selected
                          ? colors.accentSoft
                          : alreadyIncluded
                            ? colors.surfaceSubtle
                            : pressed
                              ? colors.surfaceSubtle
                              : 'transparent',
                        borderWidth: selected ? borderWidth.crisp : 0,
                        borderColor: selected
                          ? colors.borderStrong
                          : 'transparent',
                        opacity: alreadyIncluded ? 0.72 : 1,
                      },
                    ]}
                  >
                    <Ionicons
                      name={
                        alreadyIncluded
                          ? 'checkmark-circle'
                          : selected
                            ? 'checkbox'
                            : 'square-outline'
                      }
                      size={20}
                      color={
                        alreadyIncluded
                          ? colors.textMuted
                          : selected
                            ? colors.accentText
                            : colors.textSecondary
                      }
                      accessible={false}
                    />
                    <View style={styles.optionTextBlock}>
                      <AppText
                        variant={selected ? 'label' : 'bodyMedium'}
                        color={
                          alreadyIncluded
                            ? 'textMuted'
                            : selected
                              ? 'accentText'
                              : 'text'
                        }
                        numberOfLines={1}
                      >
                        {item.name}
                      </AppText>
                      <AppText
                        variant="caption"
                        color="textMuted"
                        numberOfLines={1}
                      >
                        {item.typeName} · {item.categoryName}
                      </AppText>
                    </View>
                    {alreadyIncluded ? (
                      <Chip
                        label="Already included"
                        size="sm"
                        variant="neutral"
                      />
                    ) : null}
                  </Pressable>
                );
              }}
            />
          )}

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
              title={addButtonTitle}
              variant="primary"
              loading={saving}
              disabled={selectedIds.length === 0}
              onPress={handleSubmit}
              style={styles.flexOne}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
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
  centeredState: {
    minHeight: 160,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTitleGroup: {
    flex: 1,
    gap: 2,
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
