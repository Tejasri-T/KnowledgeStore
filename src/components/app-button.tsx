import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { AppText } from './app-text';

export type AppButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';
export type AppButtonSize = 'sm' | 'md' | 'lg';

export type AppButtonProps = {
  title: string;
  onPress?: () => void;
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  icon?: ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
};

export function AppButton({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  fullWidth = false,
  icon,
  accessibilityLabel,
  accessibilityHint,
  style,
}: AppButtonProps) {
  const { borderWidth, colors, radius, spacing, touchTarget } = useTheme();
  const isDisabled = disabled || loading;

  const variantColors = {
    primary: {
      bg: colors.accent,
      bgPressed: colors.accentPressed,
      text: colors.onAccent,
      border: colors.borderStrong,
    },
    secondary: {
      bg: colors.surfaceSubtle,
      bgPressed: colors.border,
      text: colors.text,
      border: colors.borderStrong,
    },
    ghost: {
      bg: 'transparent',
      bgPressed: colors.surfaceSubtle,
      text: colors.accentText,
      border: undefined as string | undefined,
    },
    destructive: {
      bg: colors.danger,
      bgPressed: colors.dangerPressed,
      text: colors.onDanger,
      border: colors.borderStrong,
    },
  }[variant];

  const sizeStyles = {
    sm: {
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.md,
      minHeight: 36,
      hitSlop: 4,
    },
    md: {
      paddingVertical: spacing.md - 2,
      paddingHorizontal: spacing.lg,
      minHeight: touchTarget.min,
      hitSlop: 0,
    },
    lg: {
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.xl,
      minHeight: 48,
      hitSlop: 0,
    },
  }[size];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      hitSlop={sizeStyles.hitSlop}
      onPress={onPress}
      style={({ pressed }) => [
        {
          alignSelf: fullWidth ? 'stretch' : 'auto',
          minHeight: sizeStyles.minHeight,
          paddingVertical: sizeStyles.paddingVertical,
          paddingHorizontal: sizeStyles.paddingHorizontal,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          backgroundColor:
            pressed && !isDisabled ? variantColors.bgPressed : variantColors.bg,
          borderWidth: variantColors.border ? borderWidth.crisp : 0,
          borderColor: variantColors.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
          opacity: disabled && !loading ? 0.45 : loading ? 0.8 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={variantColors.text} />
      ) : (
        <>
          {icon ? <View accessible={false}>{icon}</View> : null}
          <AppText
            variant={size === 'sm' ? 'label' : 'subheading'}
            numberOfLines={1}
            style={{ color: variantColors.text }}
          >
            {title}
          </AppText>
        </>
      )}
    </Pressable>
  );
}
