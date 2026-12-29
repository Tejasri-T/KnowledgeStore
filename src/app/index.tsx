import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  AppButton,
  AppInput,
  AppText,
  Chip,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Fab,
  IconButton,
} from '@/components';
import {
  getDatabaseDiagnostics,
  type DatabaseDiagnostics,
} from '@/data/database';
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import {
  usePreferencesStore,
  type ThemePreference,
} from '@/store/preferences-store';

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const INITIAL_KEYWORDS = ['python', 'offline', 'sqlite'];

function PreviewSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();

  return (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="label" color="textMuted" style={{ textTransform: 'uppercase' }}>
        {title}
      </AppText>
      <View
        style={{
          backgroundColor: colors.surface,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          borderWidth: borderWidth.crisp,
          borderColor: colors.borderStrong,
          padding: spacing.lg,
          gap: spacing.md,
          boxShadow: shadows.card,
        }}
      >
        {children}
      </View>
    </View>
  );
}

/**
 * Temporary Stage 2 visual preview of theme tokens and reusable base components.
 * Replaced by the real Home / Drawer shell in Stages 5–6.
 */
export default function ThemeComponentsPreviewScreen() {
  const { borderWidth, colors, mode, radius, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const themePreference = usePreferencesStore((state) => state.themePreference);
  const setThemePreference = usePreferencesStore(
    (state) => state.setThemePreference
  );

  const [sampleText, setSampleText] = useState('');
  const [urlError, setUrlError] = useState('URL must start with http:// or https://');
  const [selectedFilters, setSelectedFilters] = useState<string[]>(['Website']);
  const [keywords, setKeywords] = useState<string[]>(INITIAL_KEYWORDS);
  const [dialogVisible, setDialogVisible] = useState(false);
  const [destructiveDialogVisible, setDestructiveDialogVisible] = useState(false);
  const [buttonLoading, setButtonLoading] = useState(false);
  const [dbInfo, setDbInfo] = useState<DatabaseDiagnostics | null>(null);
  const [dbInfoError, setDbInfoError] = useState<string | null>(null);

  const loadDiagnostics = () => {
    setDbInfoError(null);
    getDatabaseDiagnostics()
      .then((diagnostics) => setDbInfo(diagnostics))
      .catch((error: unknown) => {
        setDbInfoError(
          error instanceof Error ? error.message : 'Could not read DB status.'
        );
      });
  };

  useEffect(() => {
    loadDiagnostics();
  }, []);

  const toggleFilter = (label: string) => {
    setSelectedFilters((prev) =>
      prev.includes(label)
        ? prev.filter((item) => item !== label)
        : [...prev, label]
    );
  };

  const handleLoadingPress = () => {
    setButtonLoading(true);
    setTimeout(() => {
      setButtonLoading(false);
      toast.show({
        message: 'Simulated async save complete.',
        variant: 'success',
      });
    }, 900);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + spacing.lg,
          paddingBottom: insets.bottom + 96,
          paddingHorizontal: spacing.lg,
          gap: spacing.xl,
        }}
      >
        <View style={{ gap: spacing.xs }}>
          <AppText variant="title">KnowledgeStore</AppText>
          <AppText variant="caption" color="textSecondary">
            Stage 3 DB Ready / Stage 2 Preview — Active mode: {mode}
          </AppText>
        </View>

        <PreviewSection title="Database Diagnostics (Stage 3)">
          {dbInfoError ? (
            <AppText variant="caption" color="dangerText">
              {dbInfoError}
            </AppText>
          ) : dbInfo ? (
            <View style={{ gap: spacing.xs }}>
              <AppText variant="bodyMedium">
                {dbInfo.databaseName} (user_version = {dbInfo.userVersion})
              </AppText>
              <AppText variant="caption" color="textSecondary">
                Categories: {dbInfo.categoryCount} · Types: {dbInfo.typeCount} · Items:{' '}
                {dbInfo.itemCount}
              </AppText>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                <Chip
                  label={dbInfo.foreignKeysEnabled ? 'FK: ON' : 'FK: OFF'}
                  size="sm"
                  variant={dbInfo.foreignKeysEnabled ? 'accent' : 'neutral'}
                />
                <Chip
                  label={dbInfo.ftsAvailable ? 'FTS5: Ready' : 'FTS5: Missing'}
                  size="sm"
                  variant={dbInfo.ftsAvailable ? 'accent' : 'neutral'}
                />
              </View>
            </View>
          ) : (
            <AppText variant="caption" color="textMuted">
              Reading database status...
            </AppText>
          )}
          <View style={{ flexDirection: 'row' }}>
            <AppButton
              title="Refresh DB Status"
              size="sm"
              variant="secondary"
              onPress={loadDiagnostics}
            />
          </View>
        </PreviewSection>

        <PreviewSection title="Theme Preference">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {THEME_OPTIONS.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                variant="filter"
                selected={themePreference === option.value}
                onPress={() => setThemePreference(option.value)}
              />
            ))}
          </View>
        </PreviewSection>

        <PreviewSection title="Palette Swatches">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {(
              [
                ['Parchment', colors.background],
                ['Paper', colors.surface],
                ['Stone', colors.surfaceSubtle],
                ['Sage', colors.accent],
                ['Moss', colors.success],
                ['Ochre', colors.warning],
                ['Terracotta', colors.danger],
                ['Ink', colors.borderStrong],
              ] as const
            ).map(([name, swatchColor]) => (
              <View
                key={name}
                style={{ alignItems: 'center', gap: spacing.xs, minWidth: 62 }}
              >
                <View
                  style={{
                    width: 44,
                    height: 32,
                    borderRadius: radius.sm,
                    borderCurve: 'continuous',
                    backgroundColor: swatchColor,
                    borderWidth: borderWidth.crisp,
                    borderColor: colors.borderStrong,
                  }}
                />
                <AppText variant="micro" color="textSecondary">
                  {name}
                </AppText>
              </View>
            ))}
          </View>
        </PreviewSection>

        <PreviewSection title="Typography">
          <View style={{ gap: spacing.xs }}>
            <AppText variant="title">Title — Library</AppText>
            <AppText variant="heading">Heading — Saved Items</AppText>
            <AppText variant="subheading">Subheading — Card Header</AppText>
            <AppText variant="body">
              Body — Clean, compact, readable neutral slate hierarchy.
            </AppText>
            <AppText variant="bodyMedium">Body Medium — Emphasis text</AppText>
            <AppText variant="label">Label — Field Name</AppText>
            <AppText variant="caption">Caption — Secondary metadata</AppText>
            <AppText variant="micro">MICRO — BADGE / TAG</AppText>
          </View>
        </PreviewSection>

        <PreviewSection title="Buttons & Icon Buttons">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            <AppButton
              title="Primary"
              onPress={() =>
                toast.show({ message: 'Primary button pressed', variant: 'info' })
              }
            />
            <AppButton
              title="Secondary"
              variant="secondary"
              onPress={() => {}}
            />
            <AppButton title="Ghost" variant="ghost" onPress={() => {}} />
            <AppButton
              title="Delete"
              variant="destructive"
              onPress={() => setDestructiveDialogVisible(true)}
            />
            <AppButton title="Disabled" disabled onPress={() => {}} />
            <AppButton
              title="Save"
              size="sm"
              loading={buttonLoading}
              onPress={handleLoadingPress}
            />
            <AppButton
              title="Add Link"
              icon={
                <Ionicons name="link-outline" size={18} color={colors.onAccent} />
              }
              onPress={() =>
                toast.show({
                  message: 'URL copied to clipboard',
                  variant: 'success',
                })
              }
            />
          </View>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              paddingTop: spacing.xs,
            }}
          >
            <IconButton
              icon="menu-outline"
              accessibilityLabel="Open menu"
              onPress={() => toast.show({ message: 'Menu tapped' })}
            />
            <IconButton
              icon="options-outline"
              accessibilityLabel="Open filters"
              variant="subtle"
              showBadge
              onPress={() => toast.show({ message: 'Filters tapped' })}
            />
            <IconButton
              icon="grid-outline"
              accessibilityLabel="Toggle grid view"
              active
              onPress={() => {}}
            />
            <IconButton
              icon="trash-outline"
              accessibilityLabel="Delete item"
              variant="destructive"
              onPress={() => setDestructiveDialogVisible(true)}
            />
            <IconButton
              icon="share-outline"
              accessibilityLabel="Share disabled"
              disabled
            />
          </View>
        </PreviewSection>

        <PreviewSection title="Inputs">
          <AppInput
            label="Title"
            required
            placeholder="Search or enter item name"
            value={sampleText}
            onChangeText={setSampleText}
            leftSlot={
              <Ionicons
                name="search-outline"
                size={18}
                color={colors.textMuted}
              />
            }
            rightSlot={
              sampleText.length > 0 ? (
                <IconButton
                  icon="close-circle"
                  size="sm"
                  accessibilityLabel="Clear text"
                  color={colors.textMuted}
                  onPress={() => setSampleText('')}
                />
              ) : null
            }
            helperText="Required field with focus ring and clear button."
          />

          <AppInput
            label="URL"
            placeholder="https://example.com"
            value="example.com"
            error={urlError}
            onChangeText={() => setUrlError('')}
          />

          <AppInput
            label="Description"
            placeholder="Add optional notes..."
            multiline
          />
        </PreviewSection>

        <PreviewSection title="Chips & Tags">
          <View style={{ gap: spacing.xs }}>
            <AppText variant="caption" color="textMuted">
              Filter chips (tap to toggle)
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {['Website', 'Video', 'Article', 'Anime'].map((label) => (
                <Chip
                  key={label}
                  label={label}
                  variant="filter"
                  selected={selectedFilters.includes(label)}
                  onPress={() => toggleFilter(label)}
                />
              ))}
            </View>
          </View>

          <View style={{ gap: spacing.xs }}>
            <AppText variant="caption" color="textMuted">
              Removable keyword chips
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {keywords.map((keyword) => (
                <Chip
                  key={keyword}
                  label={keyword}
                  variant="accent"
                  onRemove={() =>
                    setKeywords((prev) => prev.filter((item) => item !== keyword))
                  }
                />
              ))}
              {keywords.length === 0 ? (
                <AppButton
                  title="Restore Keywords"
                  size="sm"
                  variant="secondary"
                  onPress={() => setKeywords(INITIAL_KEYWORDS)}
                />
              ) : null}
            </View>
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            <Chip label="Small Badge" size="sm" />
            <Chip label="Accent Badge" size="sm" variant="accent" />
          </View>
        </PreviewSection>

        <PreviewSection title="Dialogs & Toasts">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            <AppButton
              title="Open Confirm"
              variant="secondary"
              onPress={() => setDialogVisible(true)}
            />
            <AppButton
              title="Open Destructive"
              variant="destructive"
              onPress={() => setDestructiveDialogVisible(true)}
            />
            <AppButton
              title="Info Toast"
              variant="ghost"
              onPress={() =>
                toast.show({
                  message: 'Saved locally on device.',
                  variant: 'info',
                })
              }
            />
            <AppButton
              title="Error Toast"
              variant="ghost"
              onPress={() =>
                toast.show({
                  message: 'Export failed. Check storage access.',
                  variant: 'error',
                  actionLabel: 'Retry',
                  onAction: () =>
                    toast.show({
                      message: 'Retrying export...',
                      variant: 'info',
                    }),
                })
              }
            />
          </View>
        </PreviewSection>

        <PreviewSection title="Empty State">
          <EmptyState
            icon="bookmark-outline"
            title="No items yet"
            description="Save websites, videos, notes, and ideas to build your offline library."
            actionLabel="Add First Item"
            onAction={() =>
              toast.show({ message: 'Opens Add Item in Stage 7', variant: 'info' })
            }
          />
        </PreviewSection>

        <PreviewSection title="Error State">
          <ErrorState
            message="SQLite database could not be opened on this device."
            onRetry={() =>
              toast.show({ message: 'Retry triggered', variant: 'info' })
            }
          />
        </PreviewSection>
      </ScrollView>

      <Fab
        accessibilityLabel="Add new item"
        onPress={() =>
          toast.show({
            message: 'FAB tapped (opens /item/form in Stage 7)',
            variant: 'info',
          })
        }
      />

      <ConfirmDialog
        visible={dialogVisible}
        title="Discard draft?"
        message="Your unsaved changes will be cleared."
        confirmLabel="Discard"
        onCancel={() => setDialogVisible(false)}
        onConfirm={() => {
          setDialogVisible(false);
          toast.show({ message: 'Draft discarded', variant: 'info' });
        }}
      />

      <ConfirmDialog
        visible={destructiveDialogVisible}
        title="Delete category?"
        message="3 items will be reassigned to Others before deleting this category."
        confirmLabel="Delete"
        destructive
        onCancel={() => setDestructiveDialogVisible(false)}
        onConfirm={() => {
          setDestructiveDialogVisible(false);
          toast.show({ message: 'Category deleted (preview)', variant: 'success' });
        }}
      />
    </View>
  );
}
