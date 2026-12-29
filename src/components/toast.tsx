import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import {
  Pressable,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';
import { useToastStore, type ToastVariant } from '@/hooks/use-toast';
import { AppText } from './app-text';
import type { IoniconName } from './icon-button';

const iconByVariant: Record<ToastVariant, IoniconName> = {
  info: 'information-circle-outline',
  success: 'checkmark-circle-outline',
  error: 'alert-circle-outline',
};

export type ToastProps = {
  message: string;
  variant?: ToastVariant;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
  style?: StyleProp<ViewStyle>;
};

export function Toast({
  message,
  variant = 'info',
  actionLabel,
  onAction,
  onDismiss,
  style,
}: ToastProps) {
  const { colors, radius, shadows, spacing } = useTheme();

  const accentColor =
    variant === 'success'
      ? colors.toastSuccess
      : variant === 'error'
        ? colors.toastDanger
        : colors.toastAction;

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          paddingVertical: spacing.md,
          paddingHorizontal: spacing.lg,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          backgroundColor: colors.toastBackground,
          boxShadow: shadows.overlay,
        },
        style,
      ]}
    >
      <Ionicons
        name={iconByVariant[variant]}
        size={20}
        color={accentColor}
        accessible={false}
      />

      <AppText
        variant="bodyMedium"
        selectable={variant === 'error'}
        style={{ flex: 1, color: colors.toastText }}
      >
        {message}
      </AppText>

      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          hitSlop={8}
          onPress={() => {
            onAction();
            onDismiss?.();
          }}
          style={({ pressed }) => ({
            paddingHorizontal: spacing.xs,
            paddingVertical: spacing.xs,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <AppText variant="label" style={{ color: colors.toastAction }}>
            {actionLabel}
          </AppText>
        </Pressable>
      ) : null}

      {onDismiss ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss notification"
          hitSlop={12}
          onPress={onDismiss}
          style={({ pressed }) => ({
            padding: 2,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Ionicons
            name="close"
            size={18}
            color={colors.toastText}
            accessible={false}
          />
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Mount once at the root layout to display transient toast notifications.
 */
export function ToastHost() {
  const toast = useToastStore((state) => state.toast);
  const hide = useToastStore((state) => state.hide);
  const insets = useSafeAreaInsets();
  const { spacing } = useTheme();

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      hide(toast.id);
    }, toast.durationMs);
    return () => clearTimeout(timer);
  }, [toast, hide]);

  if (!toast) return null;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: spacing.lg,
        right: spacing.lg,
        bottom: Math.max(insets.bottom, spacing.lg) + spacing.sm,
        zIndex: 50,
      }}
    >
      <Toast
        message={toast.message}
        variant={toast.variant}
        actionLabel={toast.actionLabel}
        onAction={toast.onAction}
        onDismiss={() => hide(toast.id)}
      />
    </View>
  );
}
