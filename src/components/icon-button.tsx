import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import {
  Pressable,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/hooks/use-theme';

export type IoniconName = ComponentProps<typeof Ionicons>['name'];
export type IconButtonVariant = 'default' | 'subtle' | 'tinted' | 'destructive';
export type IconButtonSize = 'sm' | 'md' | 'lg';

export type IconButtonProps = {
  icon: IoniconName;
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress?: () => void;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  disabled?: boolean;
  active?: boolean;
  showBadge?: boolean;
  color?: string;
  style?: StyleProp<ViewStyle>;
};

export function IconButton({
  icon,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  variant = 'default',
  size = 'md',
  disabled = false,
  active = false,
  showBadge = false,
  color,
  style,
}: IconButtonProps) {
  const { borderWidth, colors, radius, touchTarget } = useTheme();

  const sizeConfig = {
    sm: { visual: 36, icon: 18 },
    md: { visual: touchTarget.min, icon: 22 },
    lg: { visual: 48, icon: 24 },
  }[size];

  const resolvedVariant = active && variant === 'default' ? 'tinted' : variant;

  const palette = {
    default: {
      bg: 'transparent',
      bgPressed: colors.surfaceSubtle,
      fg: colors.text,
      border: undefined as string | undefined,
    },
    subtle: {
      bg: colors.surface,
      bgPressed: colors.surfaceSubtle,
      fg: colors.text,
      border: colors.borderStrong,
    },
    tinted: {
      bg: colors.accentSoft,
      bgPressed: colors.border,
      fg: colors.accentText,
      border: colors.borderStrong,
    },
    destructive: {
      bg: colors.dangerSoft,
      bgPressed: colors.border,
      fg: colors.dangerText,
      border: colors.borderStrong,
    },
  }[resolvedVariant];

  const extraHitSlop = Math.max(0, Math.ceil((touchTarget.min - sizeConfig.visual) / 2));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled, selected: active }}
      disabled={disabled}
      hitSlop={extraHitSlop}
      onPress={onPress}
      style={({ pressed }) => [
        {
          width: sizeConfig.visual,
          height: sizeConfig.visual,
          borderRadius: radius.full,
          backgroundColor:
            pressed && !disabled ? palette.bgPressed : palette.bg,
          borderWidth: palette.border ? borderWidth.crisp : 0,
          borderColor: palette.border,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.4 : 1,
        },
        style,
      ]}
    >
      <Ionicons
        name={icon}
        size={sizeConfig.icon}
        color={color ?? palette.fg}
        accessible={false}
      />
      {showBadge ? (
        <View
          accessible={false}
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            width: 8,
            height: 8,
            borderRadius: radius.full,
            backgroundColor: colors.accent,
            borderWidth: 1.5,
            borderColor: colors.surface,
          }}
        />
      ) : null}
    </Pressable>
  );
}
