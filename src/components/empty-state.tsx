import { Ionicons } from '@expo/vector-icons';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { AppButton } from './app-button';
import { AppText } from './app-text';
import type { IoniconName } from './icon-button';

export type EmptyStateProps = {
  icon?: IoniconName;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
};

export function EmptyState({
  icon = 'layers-outline',
  title,
  description,
  actionLabel,
  onAction,
  style,
}: EmptyStateProps) {
  const { borderWidth, colors, radius, spacing } = useTheme();

  return (
    <View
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
          backgroundColor: colors.surfaceSubtle,
          borderWidth: borderWidth.crisp,
          borderColor: colors.borderStrong,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name={icon} size={24} color={colors.textMuted} />
      </View>

      <View style={{ alignItems: 'center', gap: spacing.xs, maxWidth: 300 }}>
        <AppText variant="heading" align="center">
          {title}
        </AppText>
        {description ? (
          <AppText variant="body" color="textSecondary" align="center">
            {description}
          </AppText>
        ) : null}
      </View>

      {actionLabel && onAction ? (
        <AppButton
          title={actionLabel}
          variant="primary"
          size="md"
          onPress={onAction}
        />
      ) : null}
    </View>
  );
}
