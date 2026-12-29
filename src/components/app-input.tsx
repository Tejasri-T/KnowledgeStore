import { useState, type ComponentProps, type ReactNode } from 'react';
import {
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { AppText } from './app-text';

export type AppInputProps = Omit<TextInputProps, 'style' | 'ref'> & {
  ref?: ComponentProps<typeof TextInput>['ref'];
  label?: string;
  required?: boolean;
  helperText?: string;
  error?: string;
  leftSlot?: ReactNode;
  rightSlot?: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
};

export function AppInput({
  ref,
  label,
  required = false,
  helperText,
  error,
  leftSlot,
  rightSlot,
  editable = true,
  multiline = false,
  onFocus,
  onBlur,
  containerStyle,
  inputStyle,
  accessibilityLabel,
  ...props
}: AppInputProps) {
  const { borderWidth, colors, radius, spacing, touchTarget, typography } = useTheme();
  const [focused, setFocused] = useState(false);

  const borderColor = error
    ? colors.danger
    : focused
      ? colors.accent
      : colors.borderStrong;

  return (
    <View style={[{ gap: spacing.xs }, containerStyle]}>
      {label ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          <AppText variant="label" color="textSecondary">
            {label}
          </AppText>
          {required ? (
            <AppText
              variant="label"
              color="dangerText"
              accessibilityLabel="required"
            >
              *
            </AppText>
          ) : null}
        </View>
      ) : null}

      <View
        style={{
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          minHeight: multiline ? 96 : touchTarget.min,
          paddingHorizontal: spacing.md,
          paddingVertical: multiline ? spacing.sm : 0,
          gap: spacing.sm,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          borderWidth: focused || error ? borderWidth.focus : borderWidth.crisp,
          borderColor,
          backgroundColor: editable ? colors.surface : colors.surfaceSubtle,
        }}
      >
        {leftSlot ? <View style={{ justifyContent: 'center' }}>{leftSlot}</View> : null}

        <TextInput
          ref={ref}
          editable={editable}
          multiline={multiline}
          accessibilityLabel={accessibilityLabel ?? label}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          textAlignVertical={multiline ? 'top' : 'center'}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            typography.body,
            {
              flex: 1,
              color: editable ? colors.text : colors.textMuted,
              paddingVertical: multiline ? spacing.xs : spacing.sm,
              minHeight: multiline ? 76 : touchTarget.min - 4,
            },
            inputStyle,
          ]}
          {...props}
        />

        {rightSlot ? <View style={{ justifyContent: 'center' }}>{rightSlot}</View> : null}
      </View>

      {error ? (
        <AppText
          variant="caption"
          color="dangerText"
          selectable
          accessibilityLiveRegion="polite"
        >
          {error}
        </AppText>
      ) : helperText ? (
        <AppText variant="caption" color="textMuted">
          {helperText}
        </AppText>
      ) : null}
    </View>
  );
}
