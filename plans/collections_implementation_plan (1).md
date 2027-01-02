# Collections — Implementation Plan (Finalized)

> [!NOTE]
> **No project files have been modified yet.** This finalized plan is grounded in the current `KnowledgeStore` codebase (`expo` ~58, `expo-sqlite`, `expo-router`, `zustand`), locks in all product and data-model decisions, and keeps V2 scope strictly focused on Collections.
>
> **V2 Scope Boundary:** Vector Search is also part of V2, but is intentionally excluded from this plan. It will have its own separate implementation stages and integration requirements rather than being mixed into the Collections stages.

## 1. Confirmed Product Decisions

| Decision | Final Choice | Rationale |
| --- | --- | --- |
| Collection name uniqueness | Unique case-insensitively (`normalized_name`) | Matches `categories`, `types`, and `keywords`; prevents identical-looking chips on Item Detail. |
| Sidebar Collections section | Single **Collections** navigation row (optional collapsed-by-default sub-list capped at 5–8 items + *"View all"*) | Keeps the drawer scannable and prevents **Settings** from being pushed off-screen when a user has many collections. |
| Collections Overview ordering | Alphabetical (`normalized_name ASC, id ASC`) | Prevents cards from jumping around when editing collections or managing memberships. |
| Collection metadata timestamps | `created_at` immutable; `updated_at` changes **only** on `name` or `description` edits | Keeps `collections.updated_at` strictly about metadata, avoids extra writes on membership changes, and stays consistent with `ON DELETE CASCADE`. |
| Membership timestamps (`added_at`) | Per-relationship in shared `collection_items` table; preserved on duplicate adds and membership updates | The same item can belong to multiple collections with different `added_at` values. |
| Removing an item from a collection | Instant remove with toast feedback (optional **Undo** if `ToastHost` supports actions) | Non-destructive action; Grid mode protects against mis-taps via a tucked corner/`⋮` control. |
| Collection Detail item picker | **Add-only** multi-select sheet (`item-picker-sheet.tsx`) | Existing members are marked as already included and cannot be accidentally removed in the add picker; removals use the explicit **Remove from Collection** action. |
| Sort options inside a collection | Reuse existing `Newest / Oldest / Alphabetical` (no `Recently Added` UI sort in V2) | `added_at` is stored and indexed now, leaving room for future sorting without expanding V2 UI. |
| Backup & export scope | Include `collections` and `collection_items` in JSON backup (`EXPORT_SCHEMA_VERSION = 2`); **export-only**; exclude `export-docx.ts` | Preserves collection structure and membership timestamps in JSON backups without expanding Word export or import scope. |

## 2. Requirements & Rule Coverage

Collections are independent user-defined groupings, separate from `categories` and `types`, backed by a shared `collection_items` join table (never separate physical SQLite tables per collection). No new npm dependencies are required.

| Rule | Enforcement Strategy |
| --- | --- |
| A collection can contain multiple items | 1-to-many from `collections.id` → `collection_items.collection_id` |
| An item can belong to multiple collections | 1-to-many from `items.id` → `collection_items.item_id` |
| An item does not have to belong to any collection | No column or FK on `items`; memberships are strictly opt-in rows in `collection_items` |
| Same item cannot be added twice to the same collection | `UNIQUE (collection_id, item_id)` in SQLite + `ON CONFLICT(collection_id, item_id) DO NOTHING` in repository (existing `added_at` untouched) |
| Deleting a collection must not delete its items | `ON DELETE CASCADE` on `collection_items.collection_id → collections.id` only; `items` untouched |
| Removing an item from a collection must not delete the item | `DELETE FROM collection_items WHERE collection_id = ? AND item_id = ?` only |
| Deleting an item removes its collection memberships | `ON DELETE CASCADE` on `collection_items.item_id → items.id` (`PRAGMA foreign_keys = ON` is already set in `client.ts`) |

## 3. Database Schema & Migration v2

Update `src/data/database/migrations.ts`: bump `LATEST_SCHEMA_VERSION` from `1` to `2` and add a transactional v2 migration that creates `collections`, `collection_items`, and the three required indexes while preserving all existing V1 data and making zero changes to the existing `items` table.

### Timestamp Semantics

- **`collections.created_at`:** Set when the collection is created; never modified afterward.
- **`collections.updated_at`:** Set to `created_at` on creation; updated **only** when `name` or `description` is modified. Adding or removing items never changes `collections.updated_at`.
- **`collection_items.added_at`:** Belongs to the `(collection_id, item_id)` relationship, not the item itself. The same item can have different `added_at` values across collections:

| `collection_id` | `item_id` | `added_at` |
| --- | --- | --- |
| `C1` | `I1` | `2027-01-01T10:00:00.000Z` |
| `C1` | `I2` | `2027-01-02T14:30:00.000Z` |
| `C2` | `I1` | `2027-01-05T09:15:00.000Z` |

```mermaid
erDiagram
    COLLECTIONS ||--o{ COLLECTION_ITEMS : contains
    ITEMS ||--o{ COLLECTION_ITEMS : belongs_to

    COLLECTIONS {
        text id PK
        text name
        text normalized_name UK
        text description
        text created_at
        text updated_at
    }
    COLLECTION_ITEMS {
        text id PK
        text collection_id FK
        text item_id FK
        text added_at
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
```

### SQL DDL (Migration v2)

```sql
CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  normalized_name TEXT NOT NULL UNIQUE CHECK (length(trim(normalized_name)) > 0),
  description TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS collection_items (
  id TEXT PRIMARY KEY NOT NULL,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL,
  UNIQUE (collection_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_collections_normalized_name_id
  ON collections(normalized_name ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_collection_items_collection_added
  ON collection_items(collection_id, added_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_collection_items_item_id
  ON collection_items(item_id);
```

> [!TIP]
> `idx_collections_updated_at_id` is intentionally omitted because no query sorts collections by `updated_at`. Also extend `DatabaseDiagnostics` in `src/data/database/client.ts` with `collectionCount` and `collectionItemCount`.

## 4. Architecture & File Impact Map

Following the existing strict boundary: UI screens never execute SQL directly; all writes/reads flow through repositories and trigger refreshes via `useLibraryStore.bumpDataVersion()`.

### Files to Create
- `src/data/repositories/collection-repository.ts` — SQLite CRUD & membership operations
- `src/app/(drawer)/collections.tsx` — thin Expo Router wrapper for Collections Overview
- `src/app/collection/[id].tsx` — thin Expo Router wrapper for Collection Detail (Stack route)
- `src/screens/collections/index.tsx` — Collections Overview screen (list/create/rename/delete)
- `src/screens/collections/collection-card.tsx` — compact collection card with count & quick actions
- `src/screens/collection-detail/index.tsx` — Collection Detail screen (search, filters, bulk add items, remove item, edit/delete collection)
- `src/screens/collection-detail/item-picker-sheet.tsx` — searchable **add-only** multi-select bottom sheet for adding existing library items into a collection
- `src/screens/item-detail/collection-picker-sheet.tsx` — searchable multi-select bottom sheet for syncing an item's collection memberships (modeled on `keyword-picker-sheet.tsx`)

### Files to Modify
- `src/data/database/migrations.ts` — add migration v2, bump `LATEST_SCHEMA_VERSION = 2`
- `src/data/database/client.ts` — add `collectionCount` and `collectionItemCount` diagnostics
- `src/domain/models.ts` — add `Collection` and `CollectionItem` types
- `src/domain/validation.ts` — generalize `validateClassificationName` and export `validateCollectionName`
- `src/domain/filters.ts` — add optional `collectionId?: string | null` to `ItemQueryParams`
- `src/data/repositories/types.ts` — add `CollectionWithCount`, `CollectionMembership`, `DeleteCollectionResult`, `CollectionRepository`; add `collections` to `Repositories`; bump `EXPORT_SCHEMA_VERSION = 2`
- `src/data/repositories/item-repository.ts` — add `collectionId` join filtering in `query()` and audit all `SELECT`/`WHERE`/`ORDER BY` expressions so every item column is table-qualified (`i.id`, `i.created_at`, etc.)
- `src/data/repositories/index.ts` — wire and export `createCollectionRepository`
- `src/store/library-store.ts` — add isolated collection-scoped filter state (`collectionFiltersById`), cleanup on collection delete, and stale-ID pruning whenever a category, type, or keyword is deleted in Settings
- `src/app/(drawer)/_layout.tsx` — register `collections` `Drawer.Screen`
- `src/app/_layout.tsx` — register `collection/[id]` `Stack.Screen`
- `src/components/drawer-content.tsx` — add **Collections** navigation row (and optional collapsed-by-default capped sub-list) and remove the outdated V1 exclusion comment
- `src/screens/item-detail/index.tsx` — add Collections card, tappable collection chips, `Add to Collection` trigger, and update delete warning copy when item belongs to collections
- Add/Edit Item screen *(optional enhancement in Stage 6)* — reuse `collection-picker-sheet.tsx` so new items can be assigned to collections at creation time
- `src/app/filters.tsx` & `src/screens/filters/index.tsx` — accept optional `collectionId` param so filter drafts/applies target that collection when opened from Collection Detail
- `src/data/repositories/export-repository.ts`, `src/domain/export.ts`, and `src/screens/settings/index.tsx` — include `collections` and `collectionItems` in JSON backup export and backup summary counts (export-only)
- `src/data/repositories/repositories.test.ts` — add migration v1→v2, timestamp semantics, FK cascade, and edge-case integration tests

### Existing Components to Reuse As-Is
- `AppText`, `AppButton`, `IconButton`, `AppInput`, `Chip`, `ConfirmDialog`, `EmptyState`, `ErrorState`, `Fab`, `ToastHost`
- `ClassificationFormDialog` — required `name`, optional `description`, validation, create/edit modes, and preserving user input on failure
- `SearchBar` — pass collection-specific placeholder (e.g. `"Search items in this collection..."`)
- `ActiveFiltersBar` — reuse with collection-scoped chips
- `ItemCard` — extend cleanly with an optional remove-from-collection action (trailing icon button in List mode; tucked corner icon or `⋮` menu in 2-column Grid mode to prevent mis-taps)

## 5. Stage-by-Stage Implementation Plan

Each stage ends with verification, summary, and pause for approval before starting the next.

### Stage 1: Schema Migration v2 & Domain Models
- **Goal:** Add `collections` and `collection_items` tables safely via transactional migration v2, lock in timestamp semantics and indexes, and add TypeScript types and validation helpers.
- **Changes:**
  - `migrations.ts`: add migration v2 (`collections`, `collection_items`, and the 3 required indexes; no changes to `items`) and bump `LATEST_SCHEMA_VERSION = 2`.
  - `client.ts`: add `collectionCount` and `collectionItemCount` to `getDatabaseDiagnostics()`.
  - `models.ts`: add `Collection` and `CollectionItem`.
  - `validation.ts`: generalize `validateClassificationName` for `'Category' | 'Type' | 'Collection'` and export `validateCollectionName`.
  - `filters.ts`: add optional `collectionId?: string | null` to `ItemQueryParams`.
- **Verification:** `npx @expo/agent-cli typecheck`, `npm test` (confirm existing V1 tests pass against migrated v2 schema).

### Stage 2: Collection Repository, Scoped Item Query & Integration Tests
- **Goal:** Build the complete, tested data layer for collections and memberships before touching any UI.
- **Repository Behavior (`src/data/repositories/collection-repository.ts`):**

| Operation | Required Behavior |
| --- | --- |
| `list()` / `listWithCounts()` | Returns collections ordered by `normalized_name ASC, id ASC` (with `itemCount`) |
| `getById(id)` | Returns `CollectionWithCount \| null` |
| `create({ name, description? })` | Case-insensitive uniqueness check via `normalized_name`; sets both `created_at` and `updated_at` to current ISO timestamp |
| `update(id, { name, description? })` | Updates `name`/`description` and sets `updated_at` to current ISO timestamp; preserves `created_at` and all memberships |
| `delete(id)` | Deletes collection and its memberships in a transaction; returns `{ deletedId, removedMembershipCount }`; `items` untouched |
| `listForItem(itemId)` / `countForItem(itemId)` | Lists or counts collections containing `itemId` |
| `listItemIds(collectionId)` | Returns member `item_id`s (used to mark already-included items in `item-picker-sheet.tsx`) |
| `addItem(collectionId, itemId)` | Inserts membership with `ON CONFLICT(collection_id, item_id) DO NOTHING` and a new `added_at` (never `INSERT OR IGNORE`, so FK errors throw); does **not** touch `collections.updated_at`; duplicate add leaves existing `added_at` unchanged |
| `addItems(collectionId, itemIds)` | Transactional bulk insert using `ON CONFLICT(collection_id, item_id) DO NOTHING`; each inserted row receives `added_at` (deterministic tie-breaking via `id ASC`); does **not** touch `collections.updated_at` |
| `removeItem(collectionId, itemId)` | Deletes only the membership row; does **not** touch `collections.updated_at` or `items` |
| `setItemCollections(itemId, collectionIds)` | Single-transaction diff: inserts new memberships with current `added_at`, preserves existing `added_at` on unchanged memberships, deletes deselected memberships, leaves `collections.updated_at` untouched on all collections |

- **Scoped Item Query (`src/data/repositories/item-repository.ts`):**
  - When `params.collectionId` is non-empty, join `INNER JOIN collection_items ci ON ci.item_id = i.id` and filter `ci.collection_id = ?`.
  - Audit all `SELECT`, `WHERE`, and `ORDER BY` expressions so every item column is table-qualified (`i.id`, `i.name`, `i.created_at`, `i.updated_at`), eliminating `ambiguous column name: id`.
  - Inside a collection, `filters.categoryIds` narrows results within the collection (`AND` with `ci.collection_id = ?`) instead of acting as a sidebar override.
  - Existing FTS5 prefix/AND search, symbol post-filter, type/keyword/date filters, and existing sort options (`Newest`, `Oldest`, `Alphabetical` with `i.id ASC` tie-breaker) compose automatically.
- **Wiring:** Update `types.ts` and `index.ts`.
- **Integration Tests (`src/data/repositories/repositories.test.ts`):**
  - **Migration v1 → v2:** Upgrading an existing V1 database preserves all items/categories/types/keywords and enforces `PRAGMA foreign_keys = ON` cascades after reconnection.
  - **Collection timestamp tests:** Creating sets both `created_at` and `updated_at`; renaming or editing description updates `updated_at` (leaving `created_at` unchanged); `addItem`, `addItems`, `removeItem`, and `setItemCollections` do **not** change `collections.updated_at`; duplicate `addItem` leaves existing `added_at` unchanged; same item in two collections holds independent `added_at` timestamps.
  - **Membership & rule tests:** Multi-item collection, multi-collection item, zero-collection item, duplicate prevention via `ON CONFLICT DO NOTHING`, FK error thrown for nonexistent `collectionId` or `itemId`, removing an item keeps the item and its other memberships, deleting a collection keeps items and FTS, deleting an item cascades memberships across all collections, renaming a collection preserves all memberships, `setItemCollections` preserves `added_at` for unchanged memberships.
  - **Scoped query tests:** `items.query({ collectionId, search, filters })` covering FTS search, symbol terms, category/type/keyword/date AND/OR logic, and existing sort options.
  - **Edge-case tests:** Empty collections, collections with many items, items belonging to many collections, duplicate collection names with different capitalization, empty/whitespace names, long collection names and descriptions, deleting a collection containing many items, and bulk `addItems` in a transaction.
- **Verification:** `npx @expo/agent-cli typecheck`, `npm test`.

### Stage 3: Navigation Shell, Sidebar Section & Scoped Filter Store
- **Goal:** Wire routing and lightweight Zustand state without disturbing existing Home/Category behavior.
- **Changes:**
  - `library-store.ts`: add `collectionFiltersById: Record<string, ItemFilters>` with `applyCollectionFilters`, `removeCollectionFilter`, `clearCollectionFilters`, cleanup on collection delete, and stale-ID pruning across `collectionFiltersById` whenever a category, type, or keyword is deleted in Settings.
  - `src/app/(drawer)/_layout.tsx`: register `collections` screen (`title: 'Collections'`).
  - `src/app/_layout.tsx`: register `collection/[id]` Stack screen.
  - Create thin route wrappers `src/app/(drawer)/collections.tsx` and `src/app/collection/[id].tsx`.
  - `drawer-content.tsx`: add a **Collections** row between **Categories** and **Settings** (with optional collapsed-by-default expandable sub-list capped at top 5–8 collections + *"View all"*), loading counts on `dataVersion` and `drawerStatus` changes.
- **Verification:** `npx @expo/agent-cli typecheck`, `npx @expo/agent-cli lint`, manual check of drawer navigation and hardware back-button behavior.

### Stage 4: Collections Overview Screen (Create, Rename, Delete)
- **Goal:** Deliver full collection CRUD on `/(drawer)/collections`.
- **Changes:**
  - `src/screens/collections/collection-card.tsx`: card showing collection name, optional description preview, accurate item count chip/caption, and `Rename`/`Delete` icon buttons (`>= 44×44` touch targets, clear accessibility labels).
  - `src/screens/collections/index.tsx`:
    - Header matching `HomeHeader` / `SettingsScreen` (drawer menu button, title `"Collections"`).
    - `FlatList` of collections ordered alphabetically (`normalized_name ASC, id ASC`).
    - States: `loading`, `error` with retry, `EmptyState` (`"No collections yet"` + `"Create Collection"` CTA).
    - Bottom-right `Fab` to create a collection.
    - Reuses `ClassificationFormDialog` for create & rename/edit (name required, description optional, preserves input on validation/duplicate errors).
    - `ConfirmDialog` for deletion explicitly stating: *"Deleting this collection will remove its item links, but your saved items will remain in your library."*
    - Tapping a card navigates via `router.push` to `/collection/[id]`.
    - Mutations call `bumpDataVersion()` and show transient toast feedback.
- **Verification:** `npx @expo/agent-cli typecheck`, `npx @expo/agent-cli lint`, manual test of alphabetical ordering, create, case-insensitive duplicate rejection, rename, description edit, delete (confirm & cancel), empty state, and persistence after app restart.

### Stage 5: Collection Detail Screen, Bulk Add Items, Scoped Search & Filters
- **Goal:** Deliver the dedicated `/collection/[id]` screen with collection-scoped browsing, add-only bulk item picking, instant removal, live FTS5 search, and advanced filters (no new sorting UI).
- **Changes:**
  - `src/screens/collection-detail/item-picker-sheet.tsx` (**Add-Only Behavior**):
    - Searchable multi-select bottom sheet (matching `keyword-picker-sheet.tsx`) allowing users to search their library and select multiple items to add via `collections.addItems(collectionId, selectedIds)`.
    - Items already in the collection are clearly marked as **Already included** (non-interactive / locked) so existing members can never be accidentally removed by unchecking in the add picker.
    - Removing an existing member happens exclusively via the explicit **Remove from Collection** action on Collection Detail (or from Item Detail).
  - `src/screens/collection-detail/index.tsx`:
    - Stack header with dynamic collection name title, filter button (badge when collection filters are active), grid/list toggle, and edit/delete collection actions (rename via `ClassificationFormDialog`, delete via `ConfirmDialog` → safe navigation using `router.canGoBack() ? router.back() : router.replace('/(drawer)/collections')`).
    - Optional description banner & item count header.
    - `SearchBar` with ~220 ms debounce (`useDebouncedValue`) querying `items.query({ collectionId, search: effectiveSearch, filters: collectionFilters })` with a monotonic `requestIdRef` stale-response guard.
    - `ActiveFiltersBar` wired to `removeCollectionFilter` / `clearCollectionFilters`.
    - `FlatList` displaying only items belonging to the collection via `ItemCard` (grid/list matching `viewMode`), plus a **Remove from Collection** action that removes immediately with toast feedback (trailing icon button in List mode; tucked corner icon or `⋮` menu in 2-column Grid mode to avoid accidental taps).
    - Bottom-right `Fab` (and empty-state CTA) for **"Add Items"** opening `item-picker-sheet.tsx`.
    - Distinct empty states: empty collection (with `"Add Items"` CTA) vs. zero search/filter matches (with `"Clear search & filters"` CTA).
    - Handles `not_found` and `error` with retry.
  - `src/app/filters.tsx` & `src/screens/filters/index.tsx`:
    - Read optional `collectionId` route param.
    - When `collectionId` is present: initialize draft from `collectionFiltersById[collectionId]`, apply via `applyCollectionFilters(collectionId, draft)`, and show category helper subtitle: *"Filter items within this collection by category."*
    - When absent: behavior is 100% unchanged for Home.
- **Verification:** `npx @expo/agent-cli typecheck`, `npx @expo/agent-cli lint`, manual test of bulk-adding items, confirming existing members cannot be removed inside the add-item picker, searching/filtering/sorting inside a collection without affecting Home, removing an item in List and Grid modes, and deleting the collection safely from Detail.

### Stage 6: Manage Collections from Item Detail (and Optional Add/Edit Item)
- **Goal:** Allow managing an item's multi-collection memberships directly from `/item/[id]` with immediate count refresh.
- **Changes:**
  - `src/screens/item-detail/collection-picker-sheet.tsx`:
    - Searchable multi-select bottom sheet matching `keyword-picker-sheet.tsx` (`Modal`, `KeyboardAvoidingView`, Android IME inset handling, checkboxes, accessibility labels).
    - Inline **`+ New Collection`** action opening `ClassificationFormDialog` so a user can create a collection and auto-select it without leaving Item Detail.
    - Saves atomically via `collections.setItemCollections(itemId, selectedIds)` on tapping **Done/Save** (preserving `added_at` on unchanged memberships and leaving `collections.updated_at` untouched).
  - `src/screens/item-detail/index.tsx`:
    - Load `collections.listForItem(item.id)` alongside item details (refreshes on `dataVersion`).
    - Render a **Collections** card showing assigned collections as tappable chips (`router.push` to `/collection/[id]`) and a compact `"Add to Collection"` / `"Manage"` button.
    - Update the item delete `ConfirmDialog` message when `itemCollections.length > 0` to mention that collection memberships will also be removed.
  - *(Optional, low-effort)* Add/Edit Item screen: reuse `collection-picker-sheet.tsx` so users can assign collections while creating or editing an item.
- **Verification:** `npx @expo/agent-cli typecheck`, `npx @expo/agent-cli lint`, manual test of adding an item to one and multiple collections, toggling off a collection, creating a new collection inline, navigating via a collection chip, and deleting an item that belongs to collections (verifying collection counts update immediately and no orphan rows remain).

### Stage 7: JSON Backup Compatibility, Edge-Case QA & Final Verification
- **Goal:** Export collections and membership timestamps in JSON backups and verify offline, accessibility, and migration reliability across the whole app.
- **JSON Export Specification (`EXPORT_SCHEMA_VERSION = 2`, Export-Only):**
  - Bump `EXPORT_SCHEMA_VERSION` to `2` in `src/data/repositories/types.ts`.
  - Include both datasets in `src/data/repositories/export-repository.ts` using the exact same field-casing convention (`camelCase` vs. `snake_case`) already used by the V1 JSON export for `items` and `categories`:
    - **Collections:** `id`, `name`, `normalized_name`, `description`, `created_at`, `updated_at`
    - **Collection memberships:** `id`, `collection_id`, `item_id`, `added_at`
  - Update backup summary counts in `src/domain/export.ts` and `src/screens/settings/index.tsx`.
  - Explicitly document in export types/comments that this version is **export-only** (JSON import/restore is deferred); `export-docx.ts` remains unchanged.
- **Final Checks:**
  - `npx @expo/agent-cli typecheck`
  - `npx @expo/agent-cli lint`
  - `npm test`
  - End-to-end Android QA: fresh install vs. v1→v2 upgrade, offline mode, light/dark themes, keyboard avoidance, long collection/item names, Grid vs. List removal touch safety, add-only `item-picker-sheet` guardrails, stale filter cleanup after deleting a category/type/keyword, hardware back button, duplicate prevention, JSON backup payload verification, and persistence across restarts.

## 6. Explicit Non-Goals (Out of Scope for Collections V2)

To keep V2 focused and avoid unnecessary schema or UI complexity, the following are intentionally left out:
- Separate physical SQLite tables per collection
- A separate table dedicated only to collection timestamps
- A `collection_id` column on the existing `items` table
- A new `Recently Added` sorting option in the UI
- A `last_activity_at` field on `collections`
- Updating `collections.updated_at` when item memberships change
- Word (`.docx`) export updates (`export-docx.ts`) and JSON backup import/restore
- **Vector Search** (tracked and implemented in its own separate V2 stages)