# Development Progress

**Last Updated:** 2026-12-29

## Currently Active Stage

- **Stage 2: Theme System, Design Tokens & Reusable Base UI Components**
  - **Goal:** Establish light/dark semantic color and layout tokens, `useTheme` hook, Zustand theme preference store (`system` | `light` | `dark`), and foundational reusable UI/feedback components (`AppText`, `AppButton`, `IconButton`, `AppInput`, `Chip`, `ConfirmDialog`, `EmptyState`, `ErrorState`, `Toast`, `Fab`).
  - **Next Step:** Create `src/theme/colors.ts`, `src/theme/tokens.ts`, `src/hooks/use-theme.ts`, and `src/store/preferences-store.ts`, build the reusable components under `src/components/`, preview them temporarily on `src/app/index.tsx` in light and dark modes, and verify with `npx tsc --noEmit` and Metro bundling.

## Completed Stages

- **Stage 1: Project Initialization & Architecture Skeleton** (2026-12-29) - Initialized Expo SDK 58.1.5 + TypeScript + Expo Router (`src/app/`) with `@/*` aliases, layered `src/` skeleton, placeholder Home route, and SDK-compatible core/drawer dependencies (`@react-navigation/drawer`, `react-native-gesture-handler`, `react-native-reanimated`, `expo-sqlite`, `zustand`, `expo-crypto`, `expo-clipboard`, `expo-file-system`, `expo-sharing`, `@expo/vector-icons`, `@react-native-community/datetimepicker`). Verified with `npx tsc --noEmit` (0 errors), `expo-doctor` (20/20), `status` (Expo Go compatible), and Android Metro bundle export (1732 modules).

## Pending Stages

1. **Stage 3: SQLite Database Schema, Migrations & Seed Data** - Thin SQLite executor adapter (`PRAGMA foreign_keys = ON`), transactional v1 migration (`PRAGMA user_version = 1`), constraints/indexes, `items_fts` FTS5 table, idempotent seed (6 categories, 11 types), and blocking DB init error recovery UI.
2. **Stage 4: Repositories, Business Logic & Automated Tests** - Typed repositories (`category`, `type`, `item`, `preferences`, `export`), domain validation/FTS5 sanitizer/date helpers, Zustand `libraryStore` (`dataVersion`), and unit/SQLite integration tests.
3. **Stage 5: Navigation Shell & Slide-In Overlay Drawer** - Root Stack wrapping slide-in Drawer (`All Items`, categories with expandable `Others`, `Settings`; no Collections) and thin placeholder Stack routes.
4. **Stage 6: Home Screen Layout, Grid/List Views & View Persistence** - Top bar, compact `ItemCard` (2-col grid / 1-col list), `FlatList`, loading/empty/error states, FAB, and persisted view mode.
5. **Stage 7: Item Creation, Editing & Full-Screen Detail Screen** - Reusable Add/Edit form (inline custom category/type entry under `Others`/`Other`, strict URLs, keyword chips, state preservation on error) and full-screen Detail page (edit, delete confirm, open URL, copy URL toast).
6. **Stage 8: Universal Live Search (FTS5) & Advanced Filters** - Debounced AND prefix FTS5 search with stale-response guard, dedicated `/filters` screen (explicit Apply, OR-within/AND-across, sidebar override, inclusive local-day date range, deterministic sort), and removable active filter chips.
7. **Stage 9: Settings, Category/Type Management & JSON Export** - Theme & default view prefs, full CRUD for non-fallback categories/types (with count warning & reassignment), and versioned export (`KnowledgeStore_Backup_YYYY-MM-DD.json`).
8. **Stage 10: Verification, Edge-Case Hardening & Final Polish** - End-to-end Android device/emulator QA, accessibility/contrast/keyboard/back-button checks, performance audit, and final static checks & tests.

## Decisions Made

- **2026-12-28 - App Name & Theme:** Display name is `KnowledgeStore`; clean, minimal neutral slate theme with subtle accent.
- **2026-12-28 - Fallback Protection & Reassignment:** Rename `Miscellaneous` to `Others`. Protected fallbacks use fixed IDs (`cat_others`, `type_other`) and `is_fallback` flag and cannot be deleted; all other predefined and custom categories/types can be renamed/deleted, transactionally reassigning affected items to `cat_others`/`type_other` with a count warning.
- **2026-12-28 - `Others` Sidebar Scope:** Expanding `Others` shows custom subcategories (`CHECK (parent_id IS NULL OR parent_id = 'cat_others')`); tapping `Others` shows items directly in `Others`.
- **2026-12-28 - Inline Custom Classification:** Selecting `Others` (category) or `Other` (type) in the Add/Edit form allows keeping the fallback or entering a new custom name saved independently; full CRUD also lives in Settings.
- **2026-12-28 - URL & Keyword Rules:** Require full `http://` or `https://` URLs (no auto-prefixing); use chip/tag input for keywords in forms and selectable existing-keyword chips in Advanced Filters.
- **2026-12-28 - Display Settings & Testing Target:** V1 display settings are limited to Theme (`System`/`Light`/`Dark`) and View Mode (`Grid`/`List`); primary testing targets are Android Emulator or physical Expo Go device.
- **2026-12-29 - Data Integrity & Behavioral Contracts:** Enforce `PRAGMA foreign_keys = ON`, `normalized_name` unique constraints, `PRAGMA user_version` transactional migrations, executor adapter, Zustand-as-coordinator (`dataVersion` only), AND prefix FTS5 search with monotonic request-ID guard, sidebar override on applied Category filter, inclusive local-day-to-UTC date ranges, deterministic `id ASC` tie-breaker, versioned export-only JSON (`schemaVersion: 1`, import deferred to V1.1), and session-per-stage tracking via `PROGRESS.md`.
- **2026-12-29 - Expo SDK 58 Tooling Baseline:** Scaffolded on Expo SDK 58.1.5 (React 19.3.0, RN 0.88.2, Reanimated 4.7.1, Gesture Handler ~3.3.0, `expo-sqlite` ~58.0.20) with `reactCompiler: true` and `typedRoutes: true`. Config plugins `expo-sqlite`, `expo-sharing`, and `@react-native-community/datetimepicker` are registered in `app.json`; `babel-preset-expo` handles Reanimated/Worklets without a custom `babel.config.js`.

## Known Issues

- **[Open] ESLint Not Yet Configured:** The default SDK 58 template does not include `eslint`; `npx expo lint` remains unconfigured until explicitly set up.
- **[Open] `android.package` Unset:** Not required for Expo Go development, but must be added to `app.json` before running `prebuild` or standalone EAS/Android builds.
