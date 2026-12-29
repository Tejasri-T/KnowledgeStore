# Personal Information Library — Implementation Plan

> [!IMPORTANT]
> **Status:** Planning finalized with your decisions and technical refinements — no project files have been created or modified yet. Confirm to begin **Stage 1**.

## 1. Project Understanding

**Source of Truth:** `about_project.txt` (`d:/Mobile_apps/KnowledgeStore/about_project.txt`)

### Purpose & Priorities
A lightweight, **offline-first** personal information management and bookmarking mobile application providing a single centralized, organized, searchable library for anything worth remembering (websites, videos, reels, movies, anime, games, articles, ideas, personal notes).

1. **Effortless saving:** Quick, uncluttered item creation via a home screen FAB.
2. **Organized storage:** Independent **Categories** (subject/domain) and **Types** (format/nature), plus **Keywords** (deliberate search terms).
3. **Fast retrieval:** Instant local full-text search (SQLite FTS5) combined with multi-criteria advanced filters.

### V1 Scope vs. Future Scope

| Feature | Status | Notes |
| --- | --- | --- |
| Add, view, edit, delete items | **V1** | Reusable form for add/edit; full-screen detail page |
| Predefined (6) & custom categories | **V1** | Custom categories nested under `Others` *(renamed from `Miscellaneous`)*; all categories can be renamed/deleted **except protected fallback `Others`** |
| Predefined (11) & custom types | **V1** | Independent from categories; all types can be renamed/deleted **except protected fallback `Other`** |
| Keywords | **V1** | Multiple keywords per item using chip/tag input & selectable filter chips |
| Grid (2-col) & List (1-col) views | **V1** | Compact cards (name, type, short description); preference persisted |
| Universal live search (SQLite FTS5) | **V1** | Debounced AND prefix search across name, description, and keywords with stale-response guard |
| Advanced filters & sorting | **V1** | Dedicated screen, explicit **Apply**, OR within group / AND across groups, removable chips |
| Slide-in overlay drawer navigation | **V1** | `All Items`, `Categories` (expandable `Others`), `Settings` |
| Settings & JSON data export | **V1** | Appearance/display prefs, manage categories/types, versioned JSON backup (export-only in V1) |
| Offline-first local storage | **V1** | No auth, no backend, no internet required |
| JSON backup import | *Future* | Deferred to V1.1; V1 export schema is designed for clean future import |
| Collections | *Future* | Explicitly **excluded** from UI/navigation in V1 |
| AI personal library assistant | *Future* | Out of scope for V1 |
| Semantic search / embeddings | *Future* | Out of scope for V1 |
| Cloud backup & synchronization | *Future* | Supported architecturally via stable IDs & repository isolation |

### Predefined Classification Seed Data
- **Categories (6):** `Technology`, `Entertainment`, `Education & Learning`, `Lifestyle`, `Ideas`, `Others` *(renamed from `Miscellaneous`; custom categories are nested under `Others`)*.
- **Types (11):** `Website`, `Movie`, `Series`, `Anime`, `Game`, `Reel`, `Video`, `Article`, `Idea`, `Note`, `Other`.
- **Protected Fallbacks (Identified by Constant IDs):** `Others` (`id = 'cat_others'`) and `Other` (`id = 'type_other'`) are identified by fixed system IDs (plus an `is_fallback` flag) rather than display names, and cannot be deleted so deleting any other category/type always has a guaranteed reassignment target. All other predefined and custom categories/types **can** be renamed and deleted.

### Technical Stack (Justified by Requirements)
- **Framework:** React Native + Expo (TypeScript)
- **Navigation:** Expo Router (Stack + slide-in Drawer overlay) with explicit native drawer dependencies: `@react-navigation/drawer`, `react-native-gesture-handler`, and `react-native-reanimated`
- **Database & Search:** `expo-sqlite` with **SQLite FTS5**
- **State Management:** Zustand (lightweight UI/filter/library coordination only — SQLite remains the single source of truth)
- **Minimal Supporting Expo Packages:** `expo-crypto` (stable UUIDs), `expo-clipboard` (copy URL), `expo-file-system` & `expo-sharing` (JSON export), `@expo/vector-icons` (included in Expo), plus a date picker component for date-range filtering.

## 2. Layered Architecture & Data Model

```mermaid
flowchart TD
    UI["Presentation Layer (src/app, src/screens, src/components)"]
    Store["Lightweight UI State (src/store — Zustand)"]
    Domain["Business Logic Layer (src/domain — models, validation, search/filter rules)"]
    Repo["Data Access Layer (src/data/repositories — repository interfaces & SQL)"]
    DB["Database Layer (src/data/database — SQLite + FTS5 + migrations)"]

    UI --> Store
    UI --> Domain
    Store --> Repo
    UI --> Repo
    Domain --> Repo
    Repo --> DB
```

**Strict boundary:** UI components and screens never execute SQL directly. All reads/writes go through repositories backed by a thin query-executor adapter interface, making future sync/storage changes and optional Node-side SQLite integration tests isolated.

```mermaid
erDiagram
    CATEGORIES ||--o{ ITEMS : classifies
    CATEGORIES ||--o{ CATEGORIES : "parent (Others)"
    TYPES ||--o{ ITEMS : formats
    ITEMS ||--o{ ITEM_KEYWORDS : has
    KEYWORDS ||--o{ ITEM_KEYWORDS : tags

    CATEGORIES {
        text id PK
        text name
        text normalized_name UK
        text description
        text parent_id FK
        integer is_predefined
        integer is_fallback
        integer sort_order
        text created_at
        text updated_at
    }
    TYPES {
        text id PK
        text name
        text normalized_name UK
        integer is_predefined
        integer is_fallback
        integer sort_order
        text created_at
        text updated_at
    }
    ITEMS {
        text id PK
        text name
        text type_id FK
        text category_id FK
        text description
        text url
        text created_at
        text updated_at
    }
    KEYWORDS {
        text id PK
        text name
        text normalized_name UK
    }
    ITEM_KEYWORDS {
        text item_id PK,FK
        text keyword_id PK,FK
    }
    PREFERENCES {
        text key PK
        text value
    }
```

### Database Integrity, Indexing & Migration Rules
- **Per-connection foreign keys:** Execute `PRAGMA foreign_keys = ON;` on every database connection open.
- **Schema constraints:**
  - `NOT NULL` on all required columns (`name`, `type_id`, `category_id`, timestamps).
  - Case-insensitive uniqueness on `categories.normalized_name`, `types.normalized_name`, and `keywords.normalized_name` (trimmed lowercase) so `"Tech"` and `"tech"` cannot duplicate.
  - Composite primary key `(item_id, keyword_id)` on `item_keywords` to prevent duplicate keyword links per item.
  - Nesting constraint on `categories`: `CHECK (parent_id IS NULL OR parent_id = 'cat_others')` so custom categories can only be nested directly under `Others`.
- **Indexes:** Create indexes on `items(category_id)`, `items(type_id)`, and `items(created_at DESC, id ASC)` for fast scoped queries and sorting.
- **FTS5 table (`items_fts`):** Stores `item_id` (unindexed), `name`, `description`, and flattened `keywords_text` (space-separated) using the default `unicode61` tokenizer. Updated atomically inside the same SQLite transaction as every item/keyword write.
- **Versioned migrations:** Track schema version with `PRAGMA user_version`. Run each migration inside an explicit transaction so any failure rolls back cleanly without partial schema state.
- **IDs & Timestamps:** UUID v4 strings (`expo-crypto`) for user-created records, fixed constant IDs (`cat_others`, `type_other`) for protected fallbacks, and ISO-8601 UTC strings for timestamps.

### State Ownership Boundary
Zustand coordinates UI state and triggers re-queries via a `dataVersion` counter, never caching or duplicating database records:

| Information | Source of Truth |
| --- | --- |
| Saved items | SQLite |
| Categories and types | SQLite |
| Keywords | SQLite |
| Theme preference & Grid/List view mode | SQLite (`preferences` table) |
| Active sidebar category & applied filters | Zustand (`libraryStore`) |
| Search bar input text | Local component state |
| Unapplied draft filter selections | Local `/filters` screen state |

## 3. Confirmed Decisions, Behavioral Contracts & Technical Challenges

### Decisions Confirmed by User
1. **App Name:** `KnowledgeStore` *(clean, minimal neutral slate theme with subtle accent)*.
2. **Deletion Behavior:** Deleting any category or type **auto-reassigns** affected items to **`Others`** (`cat_others`) or **`Other`** (`type_other`) inside a single transaction, with a count warning in the confirmation dialog.
3. **Predefined Categories & Types:** Predefined categories and types **can** be renamed and deleted, while fallback **`Others`** (`cat_others`) and **`Other`** (`type_other`) remain **protected** (non-deletable).
4. **`Others` in Sidebar:** Renamed from `Miscellaneous` to **`Others`**. Expanding it shows custom subcategories; tapping **`Others`** shows items assigned directly to `Others`, while tapping a custom subcategory shows items in that subcategory.
5. **URL Validation:** Do **not** auto-prefix `https://` — require a valid full URL with scheme (`http://` or `https://`).
6. **Keywords Input & Filter UX:** **Chip/tag input** (add on Enter/comma, tap `×` to remove) in the Add/Edit form, and selectable chips of existing keywords in Advanced Filters.
7. **Inline Custom Category/Type Creation:** In the Add/Edit Item form, selecting **`Others`** in the Category selector allows either saving directly under `Others` **or** entering a new custom category name (saved as an independent category nested under `Others`). The same pattern supports creating a custom type when selecting **`Other`** in the Type selector. Full CRUD management also remains available under **Settings**.
8. **Target Testing Environment:** Android Emulator or physical device with Expo Go.
9. **Settings → Display Preferences:** **Theme** (`System` / `Light` / `Dark`) and **View Mode** (`Grid` / `List`) only for V1.

### Explicit Behavioral Contracts
- **Search Semantics (FTS5):**
  - Uses default `unicode61` tokenizer: case-insensitive **prefix** matching on tokens (`Pyth` matches `Python`; arbitrary mid-word substrings like `rogram` → `Programming` are intentionally not matched in V1).
  - Multiple search terms use **AND** logic (`Python decorators` → `"python"* "decorators"*`).
  - Dedicated sanitizer strips/escapes FTS5 operators (`"`, `-`, `*`, `(`, `)`, `:`, `AND`, `OR`, `NOT`) so special-character queries (`C++`, `C#`, `"test"`, `foo-bar`, `()`) never throw SQL syntax errors. *(Note: default `unicode61` treats `+`, `#`, and `-` as token delimiters, so `foo-bar` matches `foo`, `bar`, and `foo-bar`.)*
  - Stale async search responses are discarded using a monotonic request-ID ref so fast typing never displays outdated results.
- **Sidebar Category vs. Advanced Filter Category Interaction:**
  - If the user is viewing a specific category from the sidebar (e.g., `Technology`) and opens Advanced Filters to apply one or more Category selections (e.g., `Entertainment`), the applied Advanced Filter Category selection **overrides** the sidebar scope (switching the active view to `Filtered Results` / `All Items` with removable category chips) rather than intersecting to zero results.
- **Date Filtering & Deterministic Sorting:**
  - Date ranges use **inclusive** local-day boundaries (`00:00:00.000` on `from` date through `23:59:59.999` on `to` date in the user's local timezone), converted to UTC ISO-8601 strings for SQL comparison.
  - Validate `from <= to` before applying; display inline feedback if inverted.
  - All sort modes (`Newest`, `Oldest`, `Alphabetical`) include a deterministic tie-breaker (`id ASC`) for identical timestamps or names.
- **Application-Wide Error Handling & Feedback:**
  - Consistent reusable UI states across screens: loading, empty, error-with-retry, and a lightweight toast/banner for transient feedback (e.g., "URL copied", save error, export status).
  - If saving an item fails, show the error message and **preserve all entered form fields** so user input is never lost.
  - If database initialization fails on launch, display a blocking recovery error state instead of letting screens execute invalid queries.
- **Versioned JSON Backup Specification (Export-Only in V1):**
  - Export filename: `KnowledgeStore_Backup_YYYY-MM-DD.json`.
  - Payload structure includes `schemaVersion` (`1`), `exportedAt` (UTC ISO-8601), `categories`, `types`, `items` (with stable IDs, timestamps, and associated keywords), and `preferences`.
  - Surfaces clear error feedback and a retry action if file generation or native sharing fails.

### Key Technical Challenges & Mitigations
- **SQLite FTS5 Query Safety:** Handled by the dedicated tokenizer/sanitizer and unit-tested against operators and punctuation.
- **FTS5 Sync Consistency:** `items`, `keywords`, `item_keywords`, and `items_fts` update inside the same SQLite transaction.
- **Native Overlay Drawer with Full-Screen Stack Routes:** Nest the slide-in Drawer inside a root Stack so `Item Detail`, `Add/Edit Item`, `Filters`, and `Manage Categories/Types` open full-screen without drawer gesture interference, with `@react-navigation/drawer`, `react-native-gesture-handler`, and `react-native-reanimated` configured from Stage 1.
- **Platform Caveat for `expo-sqlite` FTS5:** Native Android/iOS builds in Expo Go support FTS5 out of the box; verify FTS5 directly on Android (emulator or physical Expo Go device).

## 4. Planned Directory Structure

Strict directory responsibilities: `src/app/` holds thin Expo Router route wrappers and layouts only; actual screen logic lives in `src/screens/`.

```text
├── assets/
├── src/
│   ├── app/                  # Thin Expo Router routes & layouts only
│   │   ├── _layout.tsx       # Root Stack + DB bootstrap + theme & toast providers
│   │   ├── (drawer)/         # Slide-in overlay drawer group
│   │   │   ├── _layout.tsx   # Drawer config & custom sidebar content
│   │   │   ├── index.tsx     # Home / All Items / Selected Category
│   │   │   └── settings.tsx  # Settings entry route
│   │   ├── item/
│   │   │   ├── [id].tsx      # Full-screen Item Detail route
│   │   │   └── form.tsx      # Reusable Add / Edit Item route
│   │   ├── filters.tsx       # Dedicated Advanced Filters screen
│   │   └── settings/
│   │       ├── categories.tsx
│   │       └── types.tsx
│   ├── screens/              # Screen implementations & screen-private components
│   ├── components/           # Shared reusable UI components (including Toast, ErrorState)
│   ├── domain/               # TypeScript models, validation, filter/search & export rules
│   ├── data/
│   │   ├── database/         # Connection, executor adapter, migrations, seed data
│   │   └── repositories/     # SQLite repositories & interfaces
│   ├── store/                # Lightweight Zustand stores (UI/filter/library coordination)
│   ├── theme/                # Design tokens (colors, spacing, typography, radii)
│   ├── hooks/                # Reusable hooks (useTheme, useDebouncedValue, useToast)
│   └── utils/                # Date formatting, URL helpers, FTS sanitizer + tests
├── app.json
├── package.json
└── tsconfig.json
```

## 5. Stage-by-Stage Implementation Plan

Every stage ends with verification, a summary of changes, and manual test steps — then **stops for your explicit approval**.

### Stage 1: Project Initialization & Architecture Skeleton
- **Objective:** Initialize the Expo + TypeScript + Expo Router project inside `d:\Mobile_apps\KnowledgeStore` (preserving `about_project.txt`, `.agents/`, and `skills-lock.json`), set up the layered `src/` structure, configure `@/*` path aliases, and install all justified core dependencies—including explicit native drawer dependencies (`@react-navigation/drawer`, `react-native-gesture-handler`, `react-native-reanimated`).
- **Features / Components:** Minimal working Expo app with a placeholder Home route confirming TypeScript, Metro bundler, Reanimated/Gesture Handler config, and Expo Router work cleanly.
- **Files / Modules:** `package.json`, `app.json`, `tsconfig.json`, `src/app/_layout.tsx`, `src/app/index.tsx`, empty folder structure for `screens/`, `components/`, `domain/`, `data/`, `store/`, `theme/`, `hooks/`, `utils/`.
- **Dependencies:** None (initial stage).
- **Expected Result:** Clean Expo TypeScript project boots on target Android device/emulator and displays the minimal placeholder screen.
- **Verification & Testing:** `npx tsc --noEmit`, `npx expo-doctor` / config check, start Metro and verify app renders without console errors or warnings.

### Stage 2: Theme System, Design Tokens & Reusable Base UI Components
- **Objective:** Establish a consistent, minimal, compact styling system supporting Light and Dark themes plus foundational reusable UI and feedback components.
- **Features / Components:** Semantic color tokens (light/dark meeting WCAG contrast), spacing/typography/radius tokens; `useTheme` hook; Zustand theme preference store (`system` | `light` | `dark`, wired to SQLite in Stage 4); reusable components: `AppText`, `AppButton`, `IconButton` (with `>= 44×44` touch targets and accessibility labels), `AppInput`, `Chip`, `ConfirmDialog`, `EmptyState`, `ErrorState` (with retry), `Toast` / feedback banner, `Fab`.
- **Files / Modules:** `src/theme/colors.ts`, `src/theme/tokens.ts`, `src/hooks/use-theme.ts`, `src/store/preferences-store.ts`, `src/components/app-text.tsx`, `app-button.tsx`, `icon-button.tsx`, `app-input.tsx`, `chip.tsx`, `confirm-dialog.tsx`, `empty-state.tsx`, `error-state.tsx`, `toast.tsx`, `fab.tsx`.
- **Dependencies:** Stage 1.
- **Expected Result:** Consistent, typed design tokens and base components render cleanly in both light and dark modes (temporarily previewed on the placeholder screen for visual inspection).
- **Verification & Testing:** TypeScript check; visually verify light/dark contrast, touch-target sizes, typography hierarchy, and button/chip/input/dialog/toast interactions on device/emulator.

### Stage 3: SQLite Database Schema, Migrations & Seed Data
- **Objective:** Set up the local SQLite database layer with versioned migrations (`PRAGMA user_version`), per-connection foreign-key enforcement, schema constraints, indexes, FTS5 virtual table, and idempotent seeding of predefined categories and types.
- **Features / Components:**
  - Database connection helper + thin query-executor adapter interface (`src/data/database/executor.ts`) executing `PRAGMA foreign_keys = ON;`.
  - Transactional migration v1 (`PRAGMA user_version = 1`): `categories`, `types`, `items`, `keywords`, `item_keywords`, `preferences`, `items_fts`, `CHECK (parent_id IS NULL OR parent_id = 'cat_others')`, case-insensitive `normalized_name` unique constraints, and indexes on `items(category_id)`, `items(type_id)`, and `items(created_at DESC, id ASC)`.
  - Idempotent seeding of the 6 predefined categories (with fixed `cat_others` fallback) and 11 predefined types (with fixed `type_other` fallback).
  - Startup DB bootstrap with blocking error UI if initialization fails.
- **Files / Modules:** `src/domain/models.ts`, `src/data/database/executor.ts`, `src/data/database/client.ts`, `src/data/database/migrations.ts`, `src/data/database/seed.ts`, `src/data/database/index.ts`, `src/utils/id.ts`, `src/utils/date.ts`.
- **Dependencies:** Stages 1, 2.
- **Expected Result:** App initializes SQLite on startup, sets `PRAGMA user_version = 1`, creates all tables, constraints, indexes, and `items_fts`, and seeds 6 categories and 11 types once without duplicating on restart.
- **Verification & Testing:** Verify DB initialization runs cleanly on launch; confirm table counts (6 categories, 11 types), `PRAGMA foreign_keys` enabled, `PRAGMA user_version = 1`, `items_fts` availability, and idempotent restart behavior on device/emulator.

### Stage 4: Repositories, Business Logic & Automated Tests
- **Objective:** Build the data access layer and pure business logic so no UI screen ever writes SQL directly, backed by automated unit and SQLite integration tests.
- **Features / Components:**
  - Repositories: `categoryRepository` (list tree, create/rename/delete non-fallback categories nested under `cat_others`, transactionally reassign affected items to `cat_others`), `typeRepository` (list, create/rename/delete non-fallback types, transactionally reassign affected items to `type_other`), `itemRepository` (CRUD with atomic `items_fts` & keyword sync, combined search/filter/sort query with deterministic `id ASC` tie-breaker), `preferencesRepository` (get/set key-value), `exportRepository` (versioned JSON payload).
  - Domain helpers: item form validation (strict `http://`/`https://` URLs without auto-prefixing), keyword normalization & deduplication, FTS5 query sanitizer (AND prefix terms + operator stripping), local-day-to-UTC date-range converter & validator (`from <= to`), filter state types & query builder.
  - Lightweight Zustand `libraryStore` for active sidebar category, applied filters, view mode, and `dataVersion` invalidation counter.
- **Files / Modules:** `src/data/repositories/types.ts`, `category-repository.ts`, `type-repository.ts`, `item-repository.ts`, `preferences-repository.ts`, `export-repository.ts`, `index.ts`; `src/domain/validation.ts`, `src/domain/filters.ts`; `src/utils/fts.ts`, `src/utils/url.ts`; `src/store/library-store.ts`; colocated `*.test.ts` unit & repository integration tests.
- **Dependencies:** Stages 2, 3.
- **Expected Result:** Complete, typed CRUD + search/filter + export API backed by SQLite, with automated tests verifying both pure logic and multi-table SQLite integrity.
- **Verification & Testing:** Run `npx tsc --noEmit` and automated tests covering: URL validation, keyword normalization, FTS5 sanitization (special chars, multi-term AND, prefix matching), date boundaries, duplicate category/type rejection, FTS sync on item create/edit/keyword removal, category/type deletion reassignment to `cat_others`/`type_other`, and transaction rollback on failure (via the executor adapter with Node SQLite or device smoke check).

### Stage 5: Navigation Shell & Slide-In Overlay Drawer
- **Objective:** Wire up the app's navigation hierarchy using Expo Router: root Stack wrapping a slide-in overlay Drawer matching `about_project.txt`.
- **Features / Components:**
  - Custom Drawer sidebar: `All Items`, `Categories` (`Technology`, `Entertainment`, `Education & Learning`, `Lifestyle`, `Ideas`, expandable/collapsible `Others` revealing custom subcategories), and `Settings`.
  - No `Collections` entry (future scope).
  - Selecting a destination updates the active category filter / navigates and closes the drawer.
  - Placeholder thin Stack routes wired for `/item/[id]`, `/item/form`, `/filters`, `/settings/categories`, `/settings/types`.
- **Files / Modules:** `src/app/_layout.tsx`, `src/app/(drawer)/_layout.tsx`, `src/app/(drawer)/index.tsx`, `src/app/(drawer)/settings.tsx`, `src/components/drawer-content.tsx`, placeholder route files under `src/app/item/`, `src/app/filters.tsx`, `src/app/settings/`.
- **Dependencies:** Stages 2, 4.
- **Expected Result:** Users can open/close the slide-in overlay drawer via gesture or menu button, expand/collapse `Others`, switch between `All Items`, categories, and `Settings`, and the drawer closes automatically upon selection.
- **Verification & Testing:** Manual walkthrough of drawer open/close, overlay gesture smoothness, expand/collapse animation, destination switching, active-item highlight, and Android hardware back-button behavior.

### Stage 6: Home Screen Layout, Grid/List Views & View Persistence
- **Objective:** Build the main library screen layout (search/filters wired in Stage 8) with Grid and List display modes, persisted preference, and clean loading/empty/error states.
- **Features / Components:**
  - Top bar: drawer menu button, dynamic section title (`All Items` or active category name), filter icon button (opens `/filters`), grid/list toggle button.
  - Compact `ItemCard` supporting `grid` (2-column) and `list` (1-column) modes, displaying name, type badge, and short description preview.
  - `FlatList` keyed cleanly for switching between 1 and 2 columns, reactive reload on `dataVersion` change, loading/empty/error-with-retry states, and bottom-right FAB (navigates to `/item/form`).
  - View mode preference saved in and loaded from SQLite `preferences` table.
- **Files / Modules:** `src/screens/home/index.tsx`, `src/screens/home/home-header.tsx`, `src/screens/home/item-card.tsx`, `src/app/(drawer)/index.tsx` (updated).
- **Dependencies:** Stages 2, 4, 5.
- **Expected Result:** Home screen displays items scoped to the selected sidebar category in either Grid or List mode, remembers the selected mode after restarting the app, and shows clean empty/error states.
- **Verification & Testing:** Toggle Grid/List, force-close and reopen app to verify persistence, switch categories in drawer to verify title & filtering, check layout with short and long text, confirm FAB opens Add Item route.

### Stage 7: Item Creation, Editing & Full-Screen Detail Screen
- **Objective:** Deliver complete core item management (Create, View, Edit, Delete, Open URL, Copy URL) with resilient form handling and clear user feedback.
- **Features / Components:**
  - **Reusable Add/Edit Item Form (`/item/form`):** Accepts optional `itemId` param for edit mode (prepopulated). Fields: `Name` (req), `Type` selector (req; choosing `Other` lets user keep `Other` or enter a new custom type), `Category` selector (req, grouped with custom categories under `Others`; choosing `Others` lets user keep `Others` or enter a new custom category nested under `Others`), `Description` (opt), `URL` (opt, strict `http://` or `https://`), `Keywords` (opt, chip/tag entry with add on Enter/comma & tap `×` to remove). Inline validation feedback; **preserves entered form state if save fails**.
  - **Full-Screen Item Detail (`/item/[id]`):** Displays name, type & category badges, full description, clickable URL (if present), keyword chips, created & last-updated timestamps. Actions: Edit (reuses form), Delete (with `ConfirmDialog`), Open URL in external browser (`Linking.openURL` with safe error handling), Copy URL (`expo-clipboard` with `Toast` confirmation).
- **Files / Modules:** `src/app/item/form.tsx`, `src/app/item/[id].tsx`, `src/screens/item-form/index.tsx`, `src/screens/item-form/selector-sheet.tsx`, `src/screens/item-form/keyword-input.tsx`, `src/screens/item-detail/index.tsx`.
- **Dependencies:** Stages 4, 5, 6.
- **Expected Result:** Full end-to-end item lifecycle works offline; Home screen updates immediately after creating, editing, or deleting items.
- **Verification & Testing:** Create items with and without URL/description/keywords; test required-field validation, invalid URL handling, and form-state preservation on error; test keyboard avoidance on smaller screens; view full-screen detail; test Open URL & Copy URL toast; edit item and confirm `updatedAt` changes while `createdAt` stays intact; delete item (cancel vs confirm); restart app and verify persistence.

### Stage 8: Universal Live Search (FTS5) & Advanced Filters
- **Objective:** Deliver fast, offline retrieval combining debounced FTS5 live search (with stale-response protection) and the dedicated multi-criteria Advanced Filters screen.
- **Features / Components:**
  - **Home Search Bar:** Debounced (~200–250 ms) input querying `items_fts` (AND across prefix terms) across item names, descriptions, and keywords, with clear (`×`) button and monotonic request-ID guard to ignore stale async responses.
  - **Dedicated Advanced Filters Screen (`/filters`):** Draft state (changing selections does **not** alter Home results until **Apply** is pressed). Groups: Categories (multi-select OR; overrides sidebar category when applied), Types (multi-select OR), Keywords (selectable chips of existing keywords, OR), Date Added range (inclusive local-day from/to picker converted to UTC, rejects `from > to`, quick clear), Sort (`Newest`, `Oldest`, `Alphabetical`, each with `id ASC` tie-breaker). Cross-group logic is AND. Includes `Reset / Clear All` and `Apply` buttons.
  - **Active Filter Chips on Home:** Compact horizontal removable chips reflecting each active filter; tapping `×` removes that individual filter immediately and re-queries. Filter icon shows an indicator badge when filters are active.
- **Files / Modules:** `src/hooks/use-debounced-value.ts`, `src/screens/home/search-bar.tsx`, `src/screens/home/active-filters-bar.tsx`, `src/screens/home/index.tsx` (updated), `src/app/filters.tsx`, `src/screens/filters/index.tsx`.
- **Dependencies:** Stages 4, 6, 7.
- **Expected Result:** Instant local retrieval by title, description, or keyword; advanced filters apply only on tapping Apply; OR-within / AND-across logic, sidebar-category override, date boundaries, and deterministic sorting match spec exactly.
- **Verification & Testing:** Search by prefix, multi-word AND, description word, keyword, and special characters (`C++`, `C#`, `"test"`, `foo-bar`, `()`); verify rapid typing never flashes stale results; test OR within Category/Type and AND across groups; verify sidebar category override when applying a Category filter; test inclusive date boundaries and inverted-date validation; confirm navigating back without pressing Apply discards draft changes; test deterministic sorting; verify zero-results empty state offers clear-filters/search action.

### Stage 9: Settings, Category/Type Management & JSON Export
- **Objective:** Implement all V1 Settings capabilities: appearance/display preferences, category & type CRUD, and versioned JSON library backup export.
- **Features / Components:**
  - **Settings Screen:** Appearance (`System` / `Light` / `Dark`), Display preferences (default `Grid` / `List` only), navigation rows to Manage Categories and Manage Types, Data Export & Backup (Export JSON button showing item count summary).
  - **Manage Categories Screen:** Lists all categories with custom categories nested under `Others`. Supports creating custom categories under `Others`, and renaming/deleting **any category except protected fallback `Others` (`cat_others`)** (with confirmation warning showing affected item count before reassignment to `Others`). Validates case-insensitive duplicate and empty names. Drawer updates immediately.
  - **Manage Types Screen:** Lists all types. Supports creating custom types, and renaming/deleting **any type except protected fallback `Other` (`type_other`)** (with confirmation warning showing affected item count before reassignment to `Other`). Validates case-insensitive duplicate and empty names.
  - **JSON Export:** Generates versioned JSON (`schemaVersion: 1`, `exportedAt`, `categories`, `types`, `items` with keywords, `preferences`), writes `KnowledgeStore_Backup_YYYY-MM-DD.json` via `expo-file-system`, and opens native share/save sheet via `expo-sharing`, with clear error feedback and retry on failure.
- **Files / Modules:** `src/app/(drawer)/settings.tsx`, `src/screens/settings/index.tsx`, `src/app/settings/categories.tsx`, `src/screens/settings/categories.tsx`, `src/app/settings/types.tsx`, `src/screens/settings/types.tsx`, `src/domain/export.ts`.
- **Dependencies:** Stages 2, 4, 5, 7.
- **Expected Result:** Users can manage categories/types safely without breaking existing items, switch theme/display preferences with persistence across restarts, and export a complete, valid, future-import-ready JSON backup.
- **Verification & Testing:** Switch themes (Light/Dark/System) and restart app; create/rename/delete both predefined (non-fallback) and custom categories with items assigned and verify Drawer + item reassignment to `Others`; verify `Others` and `Other` cannot be deleted; attempt case-insensitive duplicate/empty category or type names; export JSON and inspect the exported file to confirm `schemaVersion`, `exportedAt`, and all entities/keywords/preferences are preserved accurately.

### Stage 10: Verification, Edge-Case Hardening & Final Polish
- **Objective:** Thoroughly verify the entire V1 application on a physical Android device and emulator, resolve edge cases, confirm accessibility and performance, and leave the codebase clean.
- **Features / Components:** Audit keyboard avoidance and dismissal on forms/search, safe-area insets, long text wrapping/truncation, large list scrolling smoothness (`FlatList` tuning), dark/light WCAG contrast, touch-target sizes (`>= 44×44`), accessibility labels on icon buttons/forms, Android hardware back button across Drawer/Stack, error states, and offline operation. Run final static analysis and tests; remove any temporary debug code or unused imports/dependencies.
- **Files / Modules:** Minor targeted fixes across existing modules as discovered during QA.
- **Dependencies:** Stages 1–9.
- **Expected Result:** Stable, accessible, responsive, clean, offline-first V1 application fully matching `about_project.txt`.
- **Verification & Testing:** Full `npx tsc --noEmit`, automated test suite, lint check, and complete end-to-end walkthrough on a physical Android device covering: offline mode, CRUD, drawer navigation, grid/list persistence, FTS5 search with special chars, combined filters + Apply semantics, category/type CRUD & reassignment, theme switching, and JSON export validity.

## 6. Working Rules Reminder
- Stages are executed **one at a time**.
- After each stage: run/build check → verify implemented features → fix issues → confirm prior stages still work → summarize changes & manual test steps → **STOP and wait for your explicit approval** before proceeding.
