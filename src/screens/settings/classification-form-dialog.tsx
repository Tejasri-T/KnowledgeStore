import { useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { AppButton, AppInput, AppText } from '@/components';
import { useTheme } from '@/hooks/use-theme';

export type ClassificationFormDialogProps = {
  visible: boolean;
  title: string;
  subtitle?: string;
  nameLabel: string;
  namePlaceholder: string;
  initialName?: string;
  showDescription?: boolean;
  initialDescription?: string;
  confirmLabel: string;
  saving?: boolean;
  error?: string | null;
  onSubmit: (values: { name: string; description: string }) => void;
  onCancel: () => void;
  onClearError?: () => void;
};

/**
 * Reusable modal form for creating or renaming categories and item types.
 * Keeps entered text intact if validation or saving fails.
 */
export function ClassificationFormDialog({
  visible,
  title,
  subtitle,
  nameLabel,
  namePlaceholder,
  initialName = '',
  showDescription = false,
  initialDescription = '',
  confirmLabel,
  saving = false,
  error = null,
  onSubmit,
  onCancel,
  onClearError,
}: ClassificationFormDialogProps) {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setName(initialName);
      setDescription(initialDescription);
      setLocalError(null);
    }
  }, [visible, initialName, initialDescription]);

  const handleSubmit = () => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setLocalError(`${nameLabel} is required.`);
      return;
    }

    setLocalError(null);
    Keyboard.dismiss();
    onSubmit({
      name: trimmed,
      description: description.trim(),
    });
  };

  const displayedError = localError ?? error ?? undefined;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!saving) {
          onCancel();
        }
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
      >
        <Pressable
          accessibilityLabel="Dismiss dialog"
          accessibilityRole="button"
          disabled={saving}
          onPress={onCancel}
          style={StyleSheet.absoluteFill}
        />

        <View
          accessibilityViewIsModal
          style={[
            styles.dialog,
            {
              backgroundColor: colors.surfaceElevated,
              borderRadius: radius.lg,
              borderCurve: 'continuous',
              borderWidth: borderWidth.crisp,
              borderColor: colors.borderStrong,
              padding: spacing.xl,
              gap: spacing.md,
              boxShadow: shadows.overlay,
            },
          ]}
        >
          <View style={{ gap: spacing.xs }}>
            <AppText variant="heading">{title}</AppText>
            {subtitle ? (
              <AppText variant="caption" color="textMuted">
                {subtitle}
              </AppText>
            ) : null}
          </View>

          <AppInput
            label={nameLabel}
            required
            value={name}
            onChangeText={(next) => {
              setName(next);
              if (localError) {
                setLocalError(null);
              }
              if (error) {
                onClearError?.();
              }
            }}
            placeholder={namePlaceholder}
            autoFocus
            editable={!saving}
            returnKeyType={showDescription ? 'next' : 'done'}
            onSubmitEditing={showDescription ? undefined : handleSubmit}
            error={displayedError}
          />

          {showDescription ? (
            <AppInput
              label="Description"
              value={description}
              onChangeText={setDescription}
              placeholder="Optional short note"
              editable={!saving}
              multiline
            />
          ) : null}

          <View
            style={[
              styles.actions,
              {
                gap: spacing.sm,
                paddingTop: spacing.xs,
              },
            ]}
          >
            <AppButton
              title="Cancel"
              variant="secondary"
              size="md"
              disabled={saving}
              onPress={onCancel}
            />
            <AppButton
              title={confirmLabel}
              variant="primary"
              size="md"
              loading={saving}
              onPress={handleSubmit}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  dialog: {
    width: '100%',
    maxWidth: 400,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
});
