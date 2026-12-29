import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppInput } from '@/components';
import { useTheme } from '@/hooks/use-theme';

export type SearchBarProps = {
  value: string;
  onChangeText: (text: string) => void;
  onClear: () => void;
  placeholder?: string;
};

export function SearchBar({
  value,
  onChangeText,
  onClear,
  placeholder = 'Search name, description, keywords...',
}: SearchBarProps) {
  const { colors, spacing } = useTheme();
  const hasValue = value.length > 0;

  return (
    <View
      style={[
        styles.container,
        {
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: spacing.xs,
        },
      ]}
    >
      <AppInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        accessibilityLabel="Search saved items"
        returnKeyType="search"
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
          hasValue ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={13}
              onPress={onClear}
              style={({ pressed }) => [
                styles.clearButton,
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
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {},
  clearButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
