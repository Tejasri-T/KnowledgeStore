import { Modal, Pressable, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { AppButton } from './app-button';
import { AppText } from './app-text';

export type ConfirmDialogProps = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!loading) {
          onCancel();
        }
      }}
    >
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          padding: spacing.xl,
          backgroundColor: colors.overlay,
        }}
      >
        <Pressable
          accessibilityLabel="Dismiss dialog"
          accessibilityRole="button"
          disabled={loading}
          onPress={onCancel}
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
          }}
        />

        <View
          accessibilityViewIsModal
          accessibilityRole="alert"
          style={{
            width: '100%',
            maxWidth: 380,
            backgroundColor: colors.surfaceElevated,
            borderRadius: radius.lg,
            borderCurve: 'continuous',
            borderWidth: borderWidth.crisp,
            borderColor: colors.borderStrong,
            padding: spacing.xl,
            gap: spacing.md,
            boxShadow: shadows.overlay,
          }}
        >
          <View style={{ gap: spacing.xs }}>
            <AppText variant="heading">{title}</AppText>
            <AppText variant="body" color="textSecondary">
              {message}
            </AppText>
          </View>

          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'flex-end',
              gap: spacing.sm,
              paddingTop: spacing.xs,
            }}
          >
            <AppButton
              title={cancelLabel}
              variant="secondary"
              size="md"
              disabled={loading}
              onPress={onCancel}
            />
            <AppButton
              title={confirmLabel}
              variant={destructive ? 'destructive' : 'primary'}
              size="md"
              loading={loading}
              onPress={onConfirm}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}
