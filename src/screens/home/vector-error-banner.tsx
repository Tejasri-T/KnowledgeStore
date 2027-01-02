import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { AppButton, AppText } from '@/components';
import { useTheme } from '@/hooks/use-theme';

export type VectorErrorBannerProps = {
  message: string;
  onSwitchToNormal: () => void;
};

/**
 * Non-blocking query-error banner shown only in Vector Search mode.
 * Keeps the user's typed query intact and offers one-tap fallback to Normal Search.
 */
export function VectorErrorBanner({
  message,
  onSwitchToNormal,
}: VectorErrorBannerProps) {
  const { borderWidth, colors, radius, spacing } = useTheme();

  return (
    <View
      style={[
        styles.banner,
        {
          marginHorizontal: spacing.lg,
          marginTop: spacing.xs,
          marginBottom: spacing.xs,
          padding: spacing.md,
          gap: spacing.sm,
          backgroundColor: colors.dangerSoft,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          borderWidth: borderWidth.hairline,
          borderColor: colors.danger,
        },
      ]}
    >
      <View style={[styles.row, { gap: spacing.sm }]}>
        <Ionicons
          name="alert-circle-outline"
          size={18}
          color={colors.dangerText}
          accessible={false}
        />
        <AppText variant="caption" color="dangerText" style={{ flex: 1 }}>
          {message}
        </AppText>
      </View>
      <AppButton
        title="Switch to Normal Search"
        variant="secondary"
        size="sm"
        onPress={onSwitchToNormal}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {},
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
});
