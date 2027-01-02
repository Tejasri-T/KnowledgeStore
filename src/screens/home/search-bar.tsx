import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppInput, AppText, ConfirmDialog } from '@/components';
import type { SearchMode } from '@/data/repositories/types';
import { useTheme } from '@/hooks/use-theme';

export type SearchBarProps = {
  value: string;
  onChangeText: (text: string) => void;
  onClear: () => void;
  placeholder?: string;
  searchMode?: SearchMode;
  onToggleVectorMode?: (enabled: boolean) => boolean;
  setupMessage?: string;
  onSubmitSearch?: () => void;
  isVectorLoading?: boolean;
  showSubmitHint?: boolean;
};

export function SearchBar({
  value,
  onChangeText,
  onClear,
  placeholder,
  searchMode = 'normal',
  onToggleVectorMode,
  setupMessage,
  onSubmitSearch,
  isVectorLoading = false,
  showSubmitHint = false,
}: SearchBarProps) {
  const { borderWidth, colors, radius, spacing } = useTheme();
  const [setupDialogVisible, setSetupDialogVisible] = useState(false);

  const hasValue = value.length > 0;
  const isVector = searchMode === 'vector';
  const resolvedPlaceholder =
    placeholder ??
    (isVector
      ? "Describe what you're looking for..."
      : 'Search name, description, keywords...');

  const handleTogglePress = () => {
    if (!onToggleVectorMode) {
      return;
    }
    const nextOn = !isVector;
    const switched = onToggleVectorMode(nextOn);
    if (nextOn && !switched) {
      setSetupDialogVisible(true);
    }
  };

  return (
    <View
      style={[
        styles.container,
        {
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: spacing.xs,
          gap: spacing.xs,
        },
      ]}
    >
      <View style={[styles.inputRow, { gap: spacing.sm }]}>
        <AppInput
          value={value}
          onChangeText={onChangeText}
          placeholder={resolvedPlaceholder}
          accessibilityLabel={
            isVector ? 'Vector search saved items' : 'Search saved items'
          }
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={isVector ? onSubmitSearch : undefined}
          containerStyle={styles.inputFlex}
          leftSlot={
            <Ionicons
              name={isVector ? 'sparkles-outline' : 'search-outline'}
              size={18}
              color={isVector ? colors.accentText : colors.textMuted}
              accessible={false}
            />
          }
          rightSlot={
            <View style={[styles.rightActions, { gap: spacing.xs }]}>
              {hasValue ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  hitSlop={10}
                  onPress={onClear}
                  style={({ pressed }) => [
                    styles.iconAction,
                    { opacity: pressed ? 0.55 : 1 },
                  ]}
                >
                  <Ionicons
                    name="close-circle"
                    size={18}
                    color={colors.textMuted}
                    accessible={false}
                  />
                </Pressable>
              ) : null}

              {isVector ? (
                isVectorLoading ? (
                  <ActivityIndicator
                    size="small"
                    color={colors.accent}
                    style={styles.iconAction}
                  />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Run vector search"
                    disabled={!hasValue}
                    hitSlop={10}
                    onPress={onSubmitSearch}
                    style={({ pressed }) => [
                      styles.iconAction,
                      { opacity: !hasValue ? 0.35 : pressed ? 0.6 : 1 },
                    ]}
                  >
                    <Ionicons
                      name="arrow-forward-circle"
                      size={22}
                      color={hasValue ? colors.accent : colors.textMuted}
                      accessible={false}
                    />
                  </Pressable>
                )
              ) : null}
            </View>
          }
        />

        {onToggleVectorMode ? (
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Vector search"
            accessibilityHint={
              isVector
                ? 'Switch back to normal keyword search'
                : 'Switch to semantic vector search'
            }
            accessibilityState={{ checked: isVector }}
            hitSlop={6}
            onPress={handleTogglePress}
            style={({ pressed }) => [
              styles.switchTrack,
              {
                backgroundColor: isVector ? colors.accent : colors.surfaceSubtle,
                borderColor: isVector ? colors.accent : colors.borderStrong,
                borderWidth: borderWidth.crisp,
                borderRadius: radius.full,
                opacity: pressed ? 0.8 : 1,
                justifyContent: isVector ? 'flex-end' : 'flex-start',
              },
            ]}
          >
            <View
              style={[
                styles.switchThumb,
                {
                  backgroundColor: colors.surface,
                  borderColor: isVector ? colors.accent : colors.borderStrong,
                  borderWidth: borderWidth.hairline,
                  borderRadius: radius.full,
                },
              ]}
            >
              <Ionicons
                name={isVector ? 'sparkles' : 'sparkles-outline'}
                size={13}
                color={isVector ? colors.accent : colors.textMuted}
                accessible={false}
              />
            </View>
          </Pressable>
        ) : null}
      </View>

      {showSubmitHint ? (
        <AppText variant="micro" color="textMuted" style={{ paddingHorizontal: spacing.xs }}>
          Press Search to find conceptually similar items
        </AppText>
      ) : null}

      <ConfirmDialog
        visible={setupDialogVisible}
        title="Set up Vector Search"
        message={
          setupMessage ??
          'Enable Vector Search and add your API key in Settings to use semantic search.'
        }
        confirmLabel="Open Settings"
        cancelLabel="Not now"
        onConfirm={() => {
          setSetupDialogVisible(false);
          router.push('/(drawer)/settings');
        }}
        onCancel={() => setSetupDialogVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {},
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  inputFlex: {
    flex: 1,
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconAction: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchTrack: {
    width: 54,
    height: 32,
    padding: 3,
    flexDirection: 'row',
    alignItems: 'center',
  },
  switchThumb: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
