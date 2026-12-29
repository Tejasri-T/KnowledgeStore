import type { DatabaseExecutor } from '@/data/database/executor';
import type { ViewMode } from '@/domain/filters';
import type { ThemePreference } from '@/store/preferences-store';
import type { PreferencesRepository } from './types';

type PreferenceRow = {
  key: string;
  value: string;
};

const VALID_THEMES = new Set<ThemePreference>(['system', 'light', 'dark']);
const VALID_VIEW_MODES = new Set<ViewMode>(['grid', 'list']);

export function createPreferencesRepository(
  executor: DatabaseExecutor
): PreferencesRepository {
  return {
    async get(key) {
      const row = await executor.getFirst<PreferenceRow>(
        'SELECT key, value FROM preferences WHERE key = ?;',
        [key]
      );
      return row?.value ?? null;
    },

    async set(key, value) {
      await executor.run(
        `INSERT INTO preferences (key, value)
         VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
        [key, value]
      );
    },

    async getAll() {
      const rows = await executor.getAll<PreferenceRow>(
        'SELECT key, value FROM preferences ORDER BY key ASC;'
      );
      const result: Record<string, string> = {};
      for (const row of rows) {
        result[row.key] = row.value;
      }
      return result;
    },

    async getThemePreference() {
      const stored = await this.get('theme');
      if (stored && VALID_THEMES.has(stored as ThemePreference)) {
        return stored as ThemePreference;
      }
      return 'system';
    },

    async setThemePreference(value) {
      await this.set('theme', value);
    },

    async getViewMode() {
      const stored = await this.get('view_mode');
      if (stored && VALID_VIEW_MODES.has(stored as ViewMode)) {
        return stored as ViewMode;
      }
      return 'grid';
    },

    async setViewMode(value) {
      await this.set('view_mode', value);
    },
  };
}
