import { useColorScheme } from 'react-native';

import {
  usePreferencesStore,
  type ThemePreference,
} from '@/store/preferences-store';
import {
  borderWidth,
  motion,
  palettes,
  radius,
  shadows,
  spacing,
  touchTarget,
  typography,
  type ColorPalette,
} from '@/theme';

export type ResolvedThemeMode = 'light' | 'dark';

export type AppTheme = {
  mode: ResolvedThemeMode;
  isDark: boolean;
  preference: ThemePreference;
  colors: ColorPalette;
  borderWidth: typeof borderWidth;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  shadows: (typeof shadows)[ResolvedThemeMode];
  motion: typeof motion;
  touchTarget: typeof touchTarget;
};

export function useTheme(): AppTheme {
  const systemScheme = useColorScheme();
  const preference = usePreferencesStore((state) => state.themePreference);

  const mode: ResolvedThemeMode =
    preference === 'system'
      ? systemScheme === 'dark'
        ? 'dark'
        : 'light'
      : preference;

  return {
    mode,
    isDark: mode === 'dark',
    preference,
    colors: palettes[mode],
    borderWidth,
    spacing,
    radius,
    typography,
    shadows: shadows[mode],
    motion,
    touchTarget,
  };
}
