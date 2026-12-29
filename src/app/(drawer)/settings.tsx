import { router, useNavigation } from 'expo-router';
import type { DrawerNavigationProp } from 'expo-router/drawer';
import type { ParamListBase } from 'expo-router/react-navigation';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  AppButton,
  AppText,
  Chip,
  IconButton,
  RoutePlaceholder,
} from '@/components';
import { getRepositories } from '@/data/repositories';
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

/**
 * Temporary Stage 5 Settings placeholder inside the Drawer shell.
 * Full preferences, category/type CRUD links, and JSON export arrive in Stage 9.
 */
export default function DrawerSettingsPlaceholder() {
  const { borderWidth, colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const navigation = useNavigation<DrawerNavigationProp<ParamListBase>>();

  const themePreference = usePreferencesStore((state) => state.themePreference);
  const setThemePreference = usePreferencesStore(
    (state) => state.setThemePreference
  );

  const handleSelectTheme = async (value: ThemePreference) => {
    setThemePreference(value);
    try {
      await getRepositories().preferences.setThemePreference(value);
    } catch {
      toast.show({
        message: 'Could not persist theme preference.',
        variant: 'error',
      });
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View
        style={{
          paddingTop: insets.top + spacing.xs,
          paddingHorizontal: spacing.sm,
          paddingBottom: spacing.xs,
          backgroundColor: colors.surface,
          borderBottomWidth: borderWidth.hairline,
          borderBottomColor: colors.border,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        }}
      >
        <IconButton
          icon="menu-outline"
          accessibilityLabel="Open navigation drawer"
          onPress={() => navigation.openDrawer()}
        />
        <AppText variant="heading" numberOfLines={1} style={{ flex: 1 }}>
          Settings
        </AppText>
      </View>

      <RoutePlaceholder
        icon="settings-outline"
        stageLabel="Stage 5 · Placeholder"
        title="Settings"
        description="Theme switching works here so you can preview the drawer in Light, Dark, and System modes. Full settings & JSON export arrive in Stage 9."
      >
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: spacing.sm,
            marginBottom: spacing.xs,
          }}
        >
          {THEME_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              variant="filter"
              selected={themePreference === option.value}
              onPress={() => void handleSelectTheme(option.value)}
            />
          ))}
        </View>

        <AppButton
          title="Manage Categories"
          variant="secondary"
          onPress={() => router.push('/settings/categories')}
        />
        <AppButton
          title="Manage Types"
          variant="secondary"
          onPress={() => router.push('/settings/types')}
        />
      </RoutePlaceholder>
    </View>
  );
}
