import { create } from 'zustand';

export type ThemePreference = 'system' | 'light' | 'dark';

type PreferencesState = {
  themePreference: ThemePreference;
  isHydrated: boolean;
  setThemePreference: (themePreference: ThemePreference) => void;
  markHydrated: (themePreference: ThemePreference) => void;
};

/**
 * In-memory theme preference mirror synchronized with the SQLite `preferences` table.
 */
export const usePreferencesStore = create<PreferencesState>((set) => ({
  themePreference: 'system',
  isHydrated: false,
  setThemePreference: (themePreference) => set({ themePreference }),
  markHydrated: (themePreference) =>
    set({ themePreference, isHydrated: true }),
}));
