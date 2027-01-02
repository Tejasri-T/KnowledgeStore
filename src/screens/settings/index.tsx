import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import type { DrawerNavigationProp } from 'expo-router/drawer';
import type { ParamListBase } from 'expo-router/react-navigation';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton, AppText, IconButton, type IoniconName } from '@/components';
import { getRepositories } from '@/data/repositories';
import {
  buildExportFilename,
  buildExportHtml,
  EXPORT_FORMAT_META,
  formatBackupSummary,
  serializeBackupPayload,
  type ExportFormat,
} from '@/domain/export';
import { buildExportDocxBytes } from '@/domain/export-docx';
import type { ViewMode } from '@/domain/filters';
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import { useLibraryStore } from '@/store/library-store';
import {
  usePreferencesStore,
  type ThemePreference,
} from '@/store/preferences-store';
import { VectorSearchSettingsSection } from './vector-search-section';

type SegmentOption<T extends string> = {
  value: T;
  label: string;
  icon: IoniconName;
};

const THEME_OPTIONS: SegmentOption<ThemePreference>[] = [
  { value: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { value: 'light', label: 'Light', icon: 'sunny-outline' },
  { value: 'dark', label: 'Dark', icon: 'moon-outline' },
];

const VIEW_MODE_OPTIONS: SegmentOption<ViewMode>[] = [
  { value: 'grid', label: 'Grid', icon: 'grid-outline' },
  { value: 'list', label: 'List', icon: 'list-outline' },
];

type LibraryCounts = {
  items: number;
  categories: number;
  types: number;
  collections: number;
};

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

type SegmentedControlProps<T extends string> = {
  options: SegmentOption<T>[];
  value: T;
  disabled?: boolean;
  onChange: (next: T) => void;
};

function SegmentedControl<T extends string>({
  options,
  value,
  disabled = false,
  onChange,
}: SegmentedControlProps<T>) {
  const { borderWidth, colors, radius, spacing, touchTarget } = useTheme();

  return (
    <View
      accessibilityRole="radiogroup"
      style={[
        styles.segmentedContainer,
        {
          backgroundColor: colors.surfaceSubtle,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          borderWidth: borderWidth.hairline,
          borderColor: colors.border,
          padding: spacing.xs,
          gap: spacing.xs,
        },
      ]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: selected, disabled }}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.segmentButton,
              {
                minHeight: touchTarget.min,
                paddingHorizontal: spacing.sm,
                gap: spacing.xs,
                borderRadius: radius.sm,
                borderCurve: 'continuous',
                backgroundColor: selected
                  ? colors.accentSoft
                  : pressed
                    ? colors.border
                    : 'transparent',
                borderWidth: selected ? borderWidth.crisp : 0,
                borderColor: selected ? colors.borderStrong : 'transparent',
              },
            ]}
          >
            <Ionicons
              name={option.icon}
              size={16}
              color={selected ? colors.accentText : colors.textSecondary}
              accessible={false}
            />
            <AppText
              variant="label"
              color={selected ? 'accentText' : 'textSecondary'}
              numberOfLines={1}
            >
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

type SettingsSectionCardProps = {
  title: string;
  children: React.ReactNode;
};

function SettingsSectionCard({ title, children }: SettingsSectionCardProps) {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();

  return (
    <View style={{ gap: spacing.xs }}>
      <AppText
        variant="micro"
        color="textMuted"
        style={{
          paddingHorizontal: spacing.xs,
          textTransform: 'uppercase',
        }}
      >
        {title}
      </AppText>
      <View
        style={{
          backgroundColor: colors.surface,
          borderRadius: radius.lg,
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

type NavigationRowProps = {
  icon: IoniconName;
  title: string;
  subtitle: string;
  onPress: () => void;
};

function NavigationRow({
  icon,
  title,
  subtitle,
  onPress,
}: NavigationRowProps) {
  const { borderWidth, colors, radius, spacing, touchTarget } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.navRow,
        {
          minHeight: touchTarget.min + 8,
          paddingVertical: spacing.xs,
          paddingHorizontal: spacing.sm,
          marginHorizontal: -spacing.sm,
          gap: spacing.md,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          backgroundColor: pressed ? colors.surfaceSubtle : 'transparent',
        },
      ]}
    >
      <View
        style={[
          styles.rowIconWrap,
          {
            backgroundColor: colors.accentSoft,
            borderRadius: radius.sm,
            borderCurve: 'continuous',
            borderWidth: borderWidth.hairline,
            borderColor: colors.border,
          },
        ]}
      >
        <Ionicons
          name={icon}
          size={18}
          color={colors.accentText}
          accessible={false}
        />
      </View>
      <View style={styles.navRowText}>
        <AppText variant="bodyMedium" numberOfLines={1}>
          {title}
        </AppText>
        <AppText variant="caption" color="textMuted" numberOfLines={1}>
          {subtitle}
        </AppText>
      </View>
      <Ionicons
        name="chevron-forward"
        size={18}
        color={colors.textMuted}
        accessible={false}
      />
    </Pressable>
  );
}

export function SettingsScreen() {
  const { borderWidth, colors, radius, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const navigation = useNavigation<DrawerNavigationProp<ParamListBase>>();

  const themePreference = usePreferencesStore((state) => state.themePreference);
  const setThemePreference = usePreferencesStore(
    (state) => state.setThemePreference
  );

  const viewMode = useLibraryStore((state) => state.viewMode);
  const setViewMode = useLibraryStore((state) => state.setViewMode);
  const dataVersion = useLibraryStore((state) => state.dataVersion);

  const [counts, setCounts] = useState<LibraryCounts | null>(null);
  const [countsError, setCountsError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(
    null
  );
  const [exportError, setExportError] = useState<{
    format: ExportFormat;
    message: string;
  } | null>(null);
  const [lastExport, setLastExport] = useState<{
    format: ExportFormat;
    filename: string;
  } | null>(null);

  const loadCounts = useCallback(async () => {
    try {
      const repos = getRepositories();
      const [itemCount, categories, types, collections] = await Promise.all([
        repos.items.countAll(),
        repos.categories.list(),
        repos.types.list(),
        repos.collections.list(),
      ]);
      setCounts({
        items: itemCount,
        categories: categories.length,
        types: types.length,
        collections: collections.length,
      });
      setCountsError(null);
    } catch (error: unknown) {
      setCountsError(
        getErrorMessage(error, 'Could not load library summary.')
      );
    }
  }, []);

  useEffect(() => {
    void loadCounts();
  }, [loadCounts, dataVersion]);

  useFocusEffect(
    useCallback(() => {
      void loadCounts();
    }, [loadCounts])
  );

  const handleSelectTheme = async (next: ThemePreference) => {
    if (next === themePreference) {
      return;
    }

    const previous = themePreference;
    setThemePreference(next);

    try {
      await getRepositories().preferences.setThemePreference(next);
    } catch (error: unknown) {
      setThemePreference(previous);
      toast.show({
        message: getErrorMessage(error, 'Could not save theme preference.'),
        variant: 'error',
      });
    }
  };

  const handleSelectViewMode = async (next: ViewMode) => {
    if (next === viewMode) {
      return;
    }

    const previous = viewMode;
    setViewMode(next);

    try {
      await getRepositories().preferences.setViewMode(next);
    } catch (error: unknown) {
      setViewMode(previous);
      toast.show({
        message: getErrorMessage(error, 'Could not save view mode preference.'),
        variant: 'error',
      });
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (exportingFormat !== null) {
      return;
    }

    setExportingFormat(format);
    setExportError(null);

    try {
      const sharingAvailable = await Sharing.isAvailableAsync();
      if (!sharingAvailable) {
        throw new Error(
          'Sharing is not available on this device to save the exported file.'
        );
      }

      const payload = await getRepositories().exportData.buildBackupPayload();
      const filename = buildExportFilename(format);
      const meta = EXPORT_FORMAT_META[format];
      const targetFile = new File(Paths.cache, filename);
      let shareUri = targetFile.uri;

      if (format === 'json') {
        const json = serializeBackupPayload(payload);
        targetFile.create({ overwrite: true });
        await targetFile.write(json, { encoding: 'utf8' });
      } else if (format === 'pdf') {
        const html = buildExportHtml(payload);
        const printed = await Print.printToFileAsync({ html, base64: true });
        if (printed.base64) {
          // Write directly into app cache from base64 to avoid Android
          // FileSystemFile.move() read-permission errors on expo-print output URIs.
          targetFile.create({ overwrite: true });
          await targetFile.write(printed.base64, { encoding: 'base64' });
        } else {
          shareUri = printed.uri;
        }
      } else {
        const docxBytes = buildExportDocxBytes(payload);
        targetFile.create({ overwrite: true });
        await targetFile.write(docxBytes);
      }

      await Sharing.shareAsync(shareUri, {
        mimeType: meta.mimeType,
        dialogTitle: meta.dialogTitle,
        UTI: meta.uti,
      });

      setLastExport({ format, filename });
      toast.show({
        message: `${meta.label} export ready: ${filename}`,
        variant: 'success',
      });
    } catch (error: unknown) {
      const label = EXPORT_FORMAT_META[format].label;
      const message = getErrorMessage(
        error,
        `Could not export ${label} file. Please try again.`
      );
      setExportError({ format, message });
      toast.show({
        message,
        variant: 'error',
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const categoriesSubtitle = counts
    ? `${counts.categories} ${counts.categories === 1 ? 'category' : 'categories'}`
    : 'Organize library sections';
  const typesSubtitle = counts
    ? `${counts.types} ${counts.types === 1 ? 'type' : 'types'}`
    : 'Manage item formats';
  const backupSummary = counts ? formatBackupSummary(counts) : null;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + spacing.xs,
            paddingHorizontal: spacing.sm,
            paddingBottom: spacing.xs,
            backgroundColor: colors.surface,
            borderBottomWidth: borderWidth.hairline,
            borderBottomColor: colors.border,
            gap: spacing.xs,
          },
        ]}
      >
        <IconButton
          icon="menu-outline"
          accessibilityLabel="Open navigation drawer"
          onPress={() => navigation.openDrawer()}
        />
        <AppText
          variant="heading"
          numberOfLines={1}
          style={{ flex: 1, marginHorizontal: spacing.xs }}
        >
          Settings
        </AppText>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: Math.max(insets.bottom, spacing.xl) + spacing.lg,
          gap: spacing.xl,
        }}
        showsVerticalScrollIndicator={false}
      >
        <SettingsSectionCard title="Appearance">
          <View style={{ gap: spacing.xs }}>
            <AppText variant="bodyMedium">Theme</AppText>
            <AppText variant="caption" color="textMuted">
              Follow your device theme or pick Light or Dark mode.
            </AppText>
          </View>
          <SegmentedControl
            options={THEME_OPTIONS}
            value={themePreference}
            onChange={(next) => void handleSelectTheme(next)}
          />
        </SettingsSectionCard>

        <SettingsSectionCard title="Display">
          <View style={{ gap: spacing.xs }}>
            <AppText variant="bodyMedium">Default View Mode</AppText>
            <AppText variant="caption" color="textMuted">
              Choose how items appear on your home screen.
            </AppText>
          </View>
          <SegmentedControl
            options={VIEW_MODE_OPTIONS}
            value={viewMode}
            onChange={(next) => void handleSelectViewMode(next)}
          />
        </SettingsSectionCard>

        <SettingsSectionCard title="Library Management">
          <View style={{ gap: spacing.xs }}>
            <NavigationRow
              icon="folder-open-outline"
              title="Manage Categories"
              subtitle={categoriesSubtitle}
              onPress={() => router.push('/settings/categories')}
            />
            <View
              style={[styles.rowDivider, { backgroundColor: colors.border }]}
            />
            <NavigationRow
              icon="pricetags-outline"
              title="Manage Types"
              subtitle={typesSubtitle}
              onPress={() => router.push('/settings/types')}
            />
          </View>

          {countsError ? (
            <View style={styles.inlineRetryRow}>
              <AppText
                variant="caption"
                color="dangerText"
                style={{ flex: 1 }}
              >
                {countsError}
              </AppText>
              <AppButton
                title="Retry"
                size="sm"
                variant="ghost"
                onPress={() => void loadCounts()}
              />
            </View>
          ) : null}
        </SettingsSectionCard>

        <VectorSearchSettingsSection />

        <SettingsSectionCard title="Data Export & Backup">
          <View style={{ gap: spacing.xs }}>
            <AppText variant="bodyMedium">Export Library</AppText>
            {backupSummary ? (
              <AppText variant="label" color="accentText">
                {backupSummary}
              </AppText>
            ) : null}
            <AppText variant="caption" color="textMuted">
              Export a versioned JSON backup (schema v2) for full data fidelity,
              or a formatted PDF / DOCX document grouped by category.
            </AppText>
          </View>

          {exportError ? (
            <View
              style={[
                styles.feedbackBanner,
                {
                  backgroundColor: colors.dangerSoft,
                  borderRadius: radius.md,
                  borderCurve: 'continuous',
                  borderWidth: borderWidth.hairline,
                  borderColor: colors.danger,
                  padding: spacing.md,
                  gap: spacing.sm,
                },
              ]}
            >
              <View style={styles.feedbackTextRow}>
                <Ionicons
                  name="alert-circle-outline"
                  size={18}
                  color={colors.dangerText}
                  accessible={false}
                />
                <AppText
                  variant="caption"
                  color="dangerText"
                  selectable
                  style={{ flex: 1 }}
                >
                  {exportError.message}
                </AppText>
              </View>
              <AppButton
                title={`Retry ${EXPORT_FORMAT_META[exportError.format].label} Export`}
                variant="secondary"
                size="sm"
                disabled={exportingFormat !== null}
                onPress={() => void handleExport(exportError.format)}
              />
            </View>
          ) : lastExport ? (
            <View
              style={[
                styles.feedbackBanner,
                {
                  backgroundColor: colors.successSoft,
                  borderRadius: radius.md,
                  borderCurve: 'continuous',
                  borderWidth: borderWidth.hairline,
                  borderColor: colors.success,
                  padding: spacing.md,
                },
              ]}
            >
              <View style={styles.feedbackTextRow}>
                <Ionicons
                  name="checkmark-circle-outline"
                  size={18}
                  color={colors.success}
                  accessible={false}
                />
                <AppText
                  variant="caption"
                  color="text"
                  selectable
                  style={{ flex: 1 }}
                >
                  Last exported ({EXPORT_FORMAT_META[lastExport.format].label}):{' '}
                  {lastExport.filename}
                </AppText>
              </View>
            </View>
          ) : null}

          <View style={{ gap: spacing.sm }}>
            <AppButton
              title={
                exportingFormat === 'json'
                  ? 'Exporting JSON...'
                  : 'Export JSON Backup'
              }
              variant="primary"
              fullWidth
              loading={exportingFormat === 'json'}
              disabled={exportingFormat !== null && exportingFormat !== 'json'}
              icon={
                <Ionicons
                  name="download-outline"
                  size={18}
                  color={colors.onAccent}
                  accessible={false}
                />
              }
              onPress={() => void handleExport('json')}
            />

            <View style={[styles.exportRow, { gap: spacing.sm }]}>
              <AppButton
                title={exportingFormat === 'pdf' ? 'Exporting...' : 'Export PDF'}
                variant="secondary"
                style={styles.exportRowButton}
                loading={exportingFormat === 'pdf'}
                disabled={exportingFormat !== null && exportingFormat !== 'pdf'}
                icon={
                  <Ionicons
                    name="document-text-outline"
                    size={18}
                    color={colors.text}
                    accessible={false}
                  />
                }
                onPress={() => void handleExport('pdf')}
              />
              <AppButton
                title={
                  exportingFormat === 'docx' ? 'Exporting...' : 'Export DOCX'
                }
                variant="secondary"
                style={styles.exportRowButton}
                loading={exportingFormat === 'docx'}
                disabled={
                  exportingFormat !== null && exportingFormat !== 'docx'
                }
                icon={
                  <Ionicons
                    name="document-outline"
                    size={18}
                    color={colors.text}
                    accessible={false}
                  />
                }
                onPress={() => void handleExport('docx')}
              />
            </View>
          </View>
        </SettingsSectionCard>

        <View style={styles.footer}>
          <AppText variant="micro" color="textMuted">
            KnowledgeStore · Offline-first local library · Backup schema v2
          </AppText>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  segmentedContainer: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  segmentButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowIconWrap: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navRowText: {
    flex: 1,
    gap: 1,
  },
  rowDivider: {
    height: 1,
    marginLeft: 48,
  },
  inlineRetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  feedbackBanner: {},
  feedbackTextRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  exportRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  exportRowButton: {
    flex: 1,
  },
  footer: {
    alignItems: 'center',
    paddingTop: 4,
  },
});
