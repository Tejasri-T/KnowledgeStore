import { Ionicons } from '@expo/vector-icons';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, IconButton } from '@/components';
import { useTheme } from '@/hooks/use-theme';

export type SelectorOption = {
  id: string;
  label: string;
  subtitle?: string;
  indented?: boolean;
};

export type SelectorSheetProps = {
  visible: boolean;
  title: string;
  options: SelectorOption[];
  selectedId: string | null;
  emptyMessage?: string;
  onSelect: (id: string) => void;
  onClose: () => void;
};

export function SelectorSheet({
  visible,
  title,
  options,
  selectedId,
  emptyMessage = 'No options available.',
  onSelect,
  onClose,
}: SelectorSheetProps) {
  const { borderWidth, colors, radius, shadows, spacing, touchTarget } =
    useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.backdrop,
          { backgroundColor: colors.overlay },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Close ${title}`}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />

        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surfaceElevated,
              borderTopLeftRadius: radius.xl,
              borderTopRightRadius: radius.xl,
              borderCurve: 'continuous',
              borderWidth: borderWidth.crisp,
              borderBottomWidth: 0,
              borderColor: colors.borderStrong,
              paddingBottom: Math.max(insets.bottom, spacing.lg),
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
            <AppText variant="heading" style={{ flex: 1 }}>
              {title}
            </AppText>
            <IconButton
              icon="close"
              accessibilityLabel={`Close ${title}`}
              onPress={onClose}
            />
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingVertical: spacing.sm,
              paddingHorizontal: spacing.md,
              gap: spacing.xs,
            }}
          >
            {options.length === 0 ? (
              <AppText
                variant="body"
                color="textMuted"
                align="center"
                style={{ paddingVertical: spacing.xl }}
              >
                {emptyMessage}
              </AppText>
            ) : (
              options.map((option) => {
                const selected = option.id === selectedId;
                return (
                  <Pressable
                    key={option.id}
                    accessibilityRole="button"
                    accessibilityLabel={option.label}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      onSelect(option.id);
                      onClose();
                    }}
                    style={({ pressed }) => [
                      styles.optionRow,
                      {
                        minHeight: touchTarget.min,
                        marginLeft: option.indented ? spacing.xl : 0,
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
                    <View style={styles.optionText}>
                      <AppText
                        variant={selected ? 'label' : 'bodyMedium'}
                        color={selected ? 'accentText' : 'text'}
                        numberOfLines={1}
                      >
                        {option.label}
                      </AppText>
                      {option.subtitle ? (
                        <AppText
                          variant="caption"
                          color={selected ? 'accentText' : 'textMuted'}
                          numberOfLines={2}
                        >
                          {option.subtitle}
                        </AppText>
                      ) : null}
                    </View>
                    {selected ? (
                      <Ionicons
                        name="checkmark"
                        size={20}
                        color={colors.accentText}
                        accessible={false}
                      />
                    ) : null}
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '72%',
    width: '100%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  optionText: {
    flex: 1,
    gap: 2,
  },
});
