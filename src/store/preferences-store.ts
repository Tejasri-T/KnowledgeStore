import { create } from 'zustand';

export type ThemePreference = 'system' | 'light' | 'dark';

type PreferencesState = {
  themePreference: ThemePreference;
  setThemePreference: (themePreference: ThemePreference) => void;
};

/**
 * In-memory preference store for Stage 2.
 * Stage 4 wires hydration and persistence to the SQLite `preferences` table.
 */
export const usePreferencesStore = create<PreferencesState>((set) => ({
  themePreference: 'system',
  setThemePreference: (themePreference) => set({ themePreference }),
}));
