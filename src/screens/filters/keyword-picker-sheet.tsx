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
import type { Keyword } from '@/domain/models';
import { useTheme } from '@/hooks/use-theme';

export type KeywordPickerSheetProps = {
  visible: boolean;
  keywords: readonly Keyword[];
  selectedIds: readonly string[];
  onToggleKeyword: (id: string) => void;
  onSelectIds: (ids: string[]) => void;
  onClearAll: () => void;
  onClose: () => void;
};

/**
 * Searchable multi-select bottom sheet for choosing keywords in Advanced Filters.
 * Selections update the local `/filters` draft only — Home is unchanged until Apply.
 */
export function KeywordPickerSheet({
  visible,
  keywords,
  selectedIds,
  onToggleKeyword,
  onSelectIds,
  onClearAll,
  onClose,
}: KeywordPickerSheetProps) {
  const { borderWidth, colors, radius, shadows, spacing, touchTarget } =
    useTheme();
  const insets = useSafeAreaInsets();
  const [searchText, setSearchText] = useState('');
  const [keyboardVisible, setKeyboardVisible] = useState(false);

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
      setKeyboardVisible(false);
    }
  }, [visible]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filteredKeywords = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    if (query.length === 0) {
      return keywords;
    }
    return keywords.filter((kw) => kw.normalizedName.includes(query));
  }, [keywords, searchText]);

  const allFilteredSelected = useMemo(
    () =>
      filteredKeywords.length > 0 &&
      filteredKeywords.every((kw) => selectedSet.has(kw.id)),
    [filteredKeywords, selectedSet]
  );

  const handleToggleSelectAll = () => {
    if (filteredKeywords.length === 0) {
      return;
    }

    if (allFilteredSelected) {
      const toRemove = new Set(filteredKeywords.map((kw) => kw.id));
      onSelectIds(selectedIds.filter((id) => !toRemove.has(id)));
      return;
    }

    const merged = new Set(selectedIds);
    for (const kw of filteredKeywords) {
      merged.add(kw.id);
    }
    onSelectIds([...merged]);
  };

  const isFiltered = searchText.trim().length > 0;
  const selectAllLabel = allFilteredSelected
    ? isFiltered
      ? 'Deselect matching'
      : 'Deselect all'
    : isFiltered
      ? `Select matching (${filteredKeywords.length})`
      : `Select all (${keywords.length})`;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close keyword selector"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />

        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              maxHeight: keyboardVisible ? '92%' : '78%',
              backgroundColor: colors.surfaceElevated,
              borderTopLeftRadius: radius.xl,
              borderTopRightRadius: radius.xl,
              borderCurve: 'continuous',
              borderWidth: borderWidth.crisp,
              borderBottomWidth: 0,
              borderColor: colors.borderStrong,
              // Avoid adding `insets.bottom` while the keyboard is open (prevents
              // Android edge-to-edge IME insets from creating a blank gap below Done
              // and crushing the keyword list).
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
              <AppText variant="heading">Select Keywords</AppText>
              <AppText variant="caption" color="textMuted">
                {selectedIds.length === 0
                  ? `${keywords.length} available`
                  : `${selectedIds.length} of ${keywords.length} selected`}
              </AppText>
            </View>
            <IconButton
              icon="close"
              accessibilityLabel="Close keyword selector"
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
              placeholder="Search keywords..."
              accessibilityLabel="Search keywords"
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
                    accessibilityLabel="Clear keyword search"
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

            <View style={styles.bulkActionsRow}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={selectAllLabel}
                accessibilityState={{
                  checked: allFilteredSelected,
                  disabled: filteredKeywords.length === 0,
                }}
                disabled={filteredKeywords.length === 0}
                hitSlop={8}
                onPress={handleToggleSelectAll}
                style={({ pressed }) => [
                  styles.selectAllButton,
                  {
                    gap: spacing.sm,
                    opacity:
                      filteredKeywords.length === 0 ? 0.4 : pressed ? 0.6 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={allFilteredSelected ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={
                    allFilteredSelected
                      ? colors.accentText
                      : colors.textSecondary
                  }
                  accessible={false}
                />
                <AppText variant="label" color="accentText">
                  {selectAllLabel}
                </AppText>
              </Pressable>

              {selectedIds.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear all selected keywords"
                  hitSlop={12}
                  onPress={onClearAll}
                  style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                >
                  <AppText variant="label" color="dangerText">
                    Clear
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          </View>

          <FlatList
            data={filteredKeywords}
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
                {keywords.length === 0
                  ? 'No keywords saved yet.'
                  : `No keywords match "${searchText.trim()}".`}
              </AppText>
            }
            renderItem={({ item }) => {
              const selected = selectedSet.has(item.id);
              return (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={item.name}
                  accessibilityState={{ checked: selected }}
                  onPress={() => onToggleKeyword(item.id)}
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
                  <AppText
                    variant={selected ? 'label' : 'bodyMedium'}
                    color={selected ? 'accentText' : 'text'}
                    numberOfLines={1}
                    style={styles.flexOne}
                  >
                    #{item.name}
                  </AppText>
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
              },
            ]}
          >
            <AppButton
              title={
                selectedIds.length > 0
                  ? `Done (${selectedIds.length})`
                  : 'Done'
              }
              variant="primary"
              fullWidth
              onPress={onClose}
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTitleGroup: {
    flex: 1,
    gap: 2,
  },
  bulkActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 28,
  },
  selectAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  footer: {},
  flexOne: {
    flex: 1,
  },
});
