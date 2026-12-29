import { Ionicons } from '@expo/vector-icons';
import {
  Pressable,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { AppText } from './app-text';

export type ChipVariant = 'neutral' | 'filter' | 'accent';
export type ChipSize = 'sm' | 'md';

export type ChipProps = {
  label: string;
  variant?: ChipVariant;
  size?: ChipSize;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  onRemove?: () => void;
  removeAccessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

export function Chip({
  label,
  variant = 'neutral',
  size = 'md',
  selected = false,
  disabled = false,
  onPress,
  onRemove,
  removeAccessibilityLabel,
  style,
}: ChipProps) {
  const { borderWidth, colors, radius, spacing } = useTheme();

  const isSelected = variant === 'accent' || selected;
  const palette = isSelected
    ? {
        bg: colors.accentSoft,
        bgPressed: colors.border,
        border: colors.borderStrong,
        text: colors.accentText,
      }
    : variant === 'filter'
      ? {
          bg: colors.surface,
          bgPressed: colors.surfaceSubtle,
          border: colors.borderStrong,
          text: colors.textSecondary,
        }
      : {
          bg: colors.surfaceSubtle,
          bgPressed: colors.border,
          border: colors.border,
          text: colors.textSecondary,
        };

  const sizeConfig =
    size === 'sm'
      ? {
          paddingVertical: 3,
          paddingHorizontal: spacing.sm,
          minHeight: 24,
          textVariant: 'micro' as const,
          iconSize: 13,
        }
      : {
          paddingVertical: 6,
          paddingHorizontal: spacing.md,
          minHeight: 34,
          textVariant: 'label' as const,
          iconSize: 15,
        };

  const content = (
    <>
      <AppText
        variant={sizeConfig.textVariant}
        numberOfLines={1}
        style={{ color: palette.text, flexShrink: 1 }}
      >
        {label}
      </AppText>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={removeAccessibilityLabel ?? `Remove ${label}`}
          disabled={disabled}
          hitSlop={12}
          onPress={onRemove}
          style={({ pressed }) => ({
            marginLeft: 2,
            opacity: pressed ? 0.5 : 1,
            alignItems: 'center',
            justifyContent: 'center',
          })}
        >
          <Ionicons
            name="close"
            size={sizeConfig.iconSize}
            color={palette.text}
            accessible={false}
          />
        </Pressable>
      ) : null}
    </>
  );

  const containerStyle: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    minHeight: sizeConfig.minHeight,
    paddingVertical: sizeConfig.paddingVertical,
    paddingLeft: sizeConfig.paddingHorizontal,
    paddingRight: onRemove ? spacing.sm : sizeConfig.paddingHorizontal,
    gap: spacing.xs,
    borderRadius: radius.full,
    borderWidth: isSelected || variant === 'filter' ? borderWidth.crisp : borderWidth.hairline,
    borderColor: palette.border,
    backgroundColor: palette.bg,
    opacity: disabled ? 0.45 : 1,
  };

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: isSelected, disabled }}
        disabled={disabled}
        hitSlop={size === 'sm' ? 6 : 4}
        onPress={onPress}
        style={({ pressed }) => [
          containerStyle,
          pressed && !disabled ? { backgroundColor: palette.bgPressed } : undefined,
          style,
        ]}
      >
        {content}
      </Pressable>
    );
  }

  return <View style={[containerStyle, style]}>{content}</View>;
}
