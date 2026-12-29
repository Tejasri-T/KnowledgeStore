import { Ionicons } from '@expo/vector-icons';
import {
  Pressable,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';
import type { IoniconName } from './icon-button';

export type FabProps = {
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress: () => void;
  icon?: IoniconName;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Fab({
  accessibilityLabel,
  accessibilityHint,
  onPress,
  icon = 'add',
  disabled = false,
  style,
}: FabProps) {
  const { borderWidth, colors, radius, shadows, spacing, touchTarget } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          position: 'absolute',
          right: spacing.lg,
          bottom: Math.max(insets.bottom, spacing.lg),
          width: touchTarget.fab,
          height: touchTarget.fab,
          borderRadius: radius.full,
          borderWidth: borderWidth.crisp,
          borderColor: colors.borderStrong,
          backgroundColor:
            pressed && !disabled ? colors.accentPressed : colors.accent,
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: shadows.raised,
          opacity: disabled ? 0.45 : pressed ? 0.92 : 1,
          transform: [{ scale: pressed && !disabled ? 0.96 : 1 }],
        },
        style,
      ]}
    >
      <Ionicons
        name={icon}
        size={26}
        color={colors.onAccent}
        accessible={false}
      />
    </Pressable>
  );
}
