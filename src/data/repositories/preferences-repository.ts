import type { DatabaseExecutor } from '@/data/database/executor';
import type { ViewMode } from '@/domain/filters';
import type { ThemePreference } from '@/store/preferences-store';
import type { CustomThresholdPreset } from '@/utils/vector';
import type {
  EmbeddingProviderId,
  PreferencesRepository,
  SearchMode,
} from './types';

type PreferenceRow = {
  key: string;
  value: string;
};

const VALID_THEMES = new Set<ThemePreference>(['system', 'light', 'dark']);
const VALID_VIEW_MODES = new Set<ViewMode>(['grid', 'list']);
const VALID_SEARCH_MODES = new Set<SearchMode>(['normal', 'vector']);
const VALID_PROVIDERS = new Set<EmbeddingProviderId>([
  'gemini',
  'openai',
  'custom',
]);
const VALID_THRESHOLD_PRESETS = new Set<CustomThresholdPreset>([
  'strict',
  'balanced',
  'broad',
]);

export const DEFAULT_GEMINI_MODEL_ID = 'gemini-embedding-2';
export const DEFAULT_GEMINI_DIMENSIONS = 768;
export const DEFAULT_OPENAI_MODEL_ID = 'text-embedding-3-small';
export const DEFAULT_OPENAI_DIMENSIONS = 512;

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

    async getVectorSearchPreferences() {
      const all = await this.getAll();
      const rawProvider = all.embedding_provider;
      const provider: EmbeddingProviderId =
        rawProvider && VALID_PROVIDERS.has(rawProvider as EmbeddingProviderId)
          ? (rawProvider as EmbeddingProviderId)
          : 'gemini';

      const defaultModel =
        provider === 'gemini'
          ? DEFAULT_GEMINI_MODEL_ID
          : provider === 'openai'
            ? DEFAULT_OPENAI_MODEL_ID
            : '';

      const rawModelId = (all.embedding_model_id ?? '').trim();
      const modelId = rawModelId.length > 0 ? rawModelId : defaultModel;

      const rawDims = all.embedding_dimensions;
      let dimensions: number | null;
      if (rawDims === 'auto') {
        dimensions = null;
      } else if (rawDims && /^\d+$/.test(rawDims)) {
        const parsed = Number.parseInt(rawDims, 10);
        dimensions = parsed > 0 ? parsed : null;
      } else {
        dimensions =
          provider === 'gemini'
            ? DEFAULT_GEMINI_DIMENSIONS
            : provider === 'openai'
              ? DEFAULT_OPENAI_DIMENSIONS
              : null;
      }

      const rawPreset = all.embedding_custom_threshold_preset;
      const customThresholdPreset: CustomThresholdPreset =
        rawPreset &&
        VALID_THRESHOLD_PRESETS.has(rawPreset as CustomThresholdPreset)
          ? (rawPreset as CustomThresholdPreset)
          : 'balanced';

      const rawMode = all.search_mode;
      const searchMode: SearchMode =
        rawMode && VALID_SEARCH_MODES.has(rawMode as SearchMode)
          ? (rawMode as SearchMode)
          : 'normal';

      const enabled = all.vector_search_enabled === 'true';

      return {
        enabled,
        consentAccepted: all.vector_search_consent_accepted === 'true',
        searchMode: enabled ? searchMode : 'normal',
        providerConfig: {
          provider,
          modelId,
          dimensions,
          customBaseUrl: (all.embedding_custom_base_url ?? '').trim(),
          customThresholdPreset,
        },
      };
    },

    async setVectorSearchPreferences(patch) {
      const updates: [string, string][] = [];
      if (patch.enabled !== undefined) {
        updates.push(['vector_search_enabled', patch.enabled ? 'true' : 'false']);
      }
      if (patch.consentAccepted !== undefined) {
        updates.push([
          'vector_search_consent_accepted',
          patch.consentAccepted ? 'true' : 'false',
        ]);
      }
      if (patch.searchMode !== undefined) {
        updates.push(['search_mode', patch.searchMode]);
      }
      if (patch.providerConfig) {
        const cfg = patch.providerConfig;
        if (cfg.provider !== undefined) {
          updates.push(['embedding_provider', cfg.provider]);
        }
        if (cfg.modelId !== undefined) {
          updates.push(['embedding_model_id', cfg.modelId.trim()]);
        }
        if (cfg.dimensions !== undefined) {
          updates.push([
            'embedding_dimensions',
            cfg.dimensions === null ? 'auto' : String(Math.round(cfg.dimensions)),
          ]);
        }
        if (cfg.customBaseUrl !== undefined) {
          updates.push(['embedding_custom_base_url', cfg.customBaseUrl.trim()]);
        }
        if (cfg.customThresholdPreset !== undefined) {
          updates.push([
            'embedding_custom_threshold_preset',
            cfg.customThresholdPreset,
          ]);
        }
      }

      await executor.withTransaction(async (tx) => {
        for (const [key, value] of updates) {
          await tx.run(
            `INSERT INTO preferences (key, value)
             VALUES (?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
            [key, value]
          );
        }
      });
    },
  };
}
