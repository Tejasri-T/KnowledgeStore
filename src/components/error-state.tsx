import { Ionicons } from '@expo/vector-icons';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { AppButton } from './app-button';
import { AppText } from './app-text';

export type ErrorStateProps = {
  title?: string;
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
  style?: StyleProp<ViewStyle>;
};

export function ErrorState({
  title = 'Something went wrong',
  message,
  retryLabel = 'Try again',
  onRetry,
  style,
}: ErrorStateProps) {
  const { borderWidth, colors, radius, spacing } = useTheme();

  return (
    <View
      accessibilityRole="alert"
      style={[
        {
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: spacing.xl,
          paddingVertical: spacing.xxl,
          gap: spacing.md,
        },
        style,
      ]}
    >
      <View
        accessible={false}
        style={{
          width: 52,
          height: 52,
          borderRadius: radius.full,
          backgroundColor: colors.dangerSoft,
          borderWidth: borderWidth.crisp,
          borderColor: colors.borderStrong,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="alert-circle-outline" size={26} color={colors.dangerText} />
      </View>

      <View style={{ alignItems: 'center', gap: spacing.xs, maxWidth: 320 }}>
        <AppText variant="heading" align="center">
          {title}
        </AppText>
        <AppText variant="body" color="textSecondary" align="center" selectable>
          {message}
        </AppText>
      </View>

      {onRetry ? (
        <AppButton
          title={retryLabel}
          variant="secondary"
          size="md"
          onPress={onRetry}
        />
      ) : null}
    </View>
  );
}
