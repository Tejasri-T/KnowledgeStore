# Vector Search — Finalized Implementation Plan (V2, API Embeddings)

> [!IMPORTANT]
> **Status:** Specification frozen for V2 with confirmed product decisions and all review refinements — **no project source files have been modified yet.**
> Grounded in the current `KnowledgeStore` codebase (`expo` ~58.1.5, `expo-sqlite` ~58.0.20, `react-native` 0.88.2, schema `user_version = 3`, **100% Expo Go compatible**). Ready to begin **Stage 0** with **Google Gemini** as the first/default provider.

## 1. Confirmed Product Decisions

| # | Decision | Final Choice | Impact |
| --- | --- | --- | --- |
| 1 | **Authentication** | **BYOK (Bring Your Own Key)** | User enters their own API key in Settings; stored in OS-backed **`expo-secure-store`** on Android/iOS (session-only memory with warning on Web). Zero backend needed; 100% Expo Go compatible. Users are responsible for provider billing. |
| 2 | **API Providers** | **Google Gemini (Default / First), OpenAI, and Custom OpenAI-Compatible presets** | Pluggable `EmbeddingApiAdapter` supporting all three (including optional keyless custom endpoints for local servers like Ollama / LM Studio). Sequenced in Stage 2: **Google Gemini first (Stage 2a)**, then **OpenAI + Custom OpenAI-Compatible (Stage 2b)**. |
| 3 | **Search Modes** | **Toggle between Normal Search (FTS5) and Vector Search** | No Hybrid/RRF fusion in V2 — predictable mode toggle matching their distinct interaction triggers (live offline typing vs. submit-triggered API query). Both retrieval engines stay cleanly separated. |
| 4 | **Query Trigger** | **Normal: unchanged (live 220 ms debounce). Vector: Search / Enter submit only** | Zero keystroke API calls, predictable cost, and zero changes to existing Normal search behavior. |
| 5 | **Embedding Fields & Scope** | **`Name + Description + Keywords` only; both Home & Collection Detail** | Matches `items_fts`, keeps URLs private, avoids unnecessary re-embedding on category/type renames or reassignments. One active embedding model configuration per library in V2. |

## 2. Executive Assessment & Codebase Fit

### Why This Design Fits `KnowledgeStore` Well
- **100% Expo Go compatible:** No on-device ML runtime, no bundled model downloads, and no `ios/` or `android/` prebuild required. Only two Expo Go–included SDK 58 packages are added: `expo-secure-store` (~58.0.4) and `expo-network` (~58.0.6).
- **Zero bloat & low RAM:** Embeddings are generated via API, stored locally as compact L2-normalized little-endian `Float32` BLOBs in SQLite, and scanned locally on-device.
- **Clean existing boundaries:**
  - `DatabaseExecutor` (`src/data/database/executor.ts`) decouples SQLite so schema, queue, hashing, and vector search can all be tested in Node 24 (`node:sqlite`) via `npm test`.
  - `ItemRepository.query()` (`src/data/repositories/item-repository.ts`) is the shared query entry point for **Home** (`src/screens/home/index.tsx`) and **Collection Detail** (`src/screens/collection-detail/index.tsx`).
  - `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL` are already enforced on every connection (`src/data/database/client.ts`).
  - `PRAGMA user_version` is currently **`3`** (`v1` core + `items_fts`, `v2` collections, `v3` `item_images`), so Vector Search lands cleanly as **Migration v4**.

### Honest Trade-Offs & Guardrails
- **Offline-first & foreground-sync nuance:** Creating/editing/deleting items, Normal search (FTS5), and scanning already-stored vectors all work offline. Generating new embeddings requires internet and runs while the app is **active in the foreground** (pausing safely when backgrounded or offline and resuming automatically from SQLite state on foreground/reconnect — no native background task daemon is promised). Offline or failed requests never block item saves and show a clear non-blocking fallback with a one-tap **"Switch to Normal Search"** action.
- **Privacy & billing transparency:** Item `name`, `description`, and `keywords` (never `url`) are sent to the user's configured provider. Users explicitly opt in via a one-time consent notice in Settings before the first embedding request, with a clear note that BYOK usage is billed to their provider account.
- **Uncalibrated scores & custom model variance:** Cosine similarity always ranks every item even when nothing matches. Apply a calibrated minimum similarity threshold (`minScore`) per built-in preset (`Gemini`, `OpenAI`). For **Custom** providers — whose embedding models have widely varying score distributions — apply a conservative fallback floor plus a 3-step **Strict / Balanced / Broad** sensitivity selector in Settings.

## 3. Dual Retrieval UX: Normal Search vs. Vector Search

### Mode 1: Normal Search (`normal` — Default, Unchanged)
- Exact existing SQLite FTS5 AND-prefix search (`items_fts`) + symbol post-filter (`C++`, `C#`, `.NET`).
- Exact existing live **220 ms** debounced behavior.
- Instant, 100% offline, zero API calls.

### Mode 2: Vector Search (`vector`)
- **Explicit submit only:** Typing updates the input text without firing any API call. Pressing keyboard **Search / Enter** (or tapping the inline search submit button in `SearchBar`) triggers the query embedding request.
- Clearing the search input clears results immediately.
- **Prompt when unsubmitted:** When the user edits the query text in `vector` mode before pressing Search, show a compact hint (*"Press Search to find conceptually similar items"*).
- **Re-filtering & live index refresh without extra API calls:** Cache the last submitted query vector (plus an in-memory LRU cache of recent queries). If the user changes a category/type/keyword/date filter, or when background sync finishes indexing new items and bumps `dataVersion`, re-score locally against the cached query vector with **0 extra API calls** so newly indexed items become searchable without restarting the app.
- **Separate query vs. sync error feedback:**
  - **Query embedding failures** (offline, missing key, `401`/`403`, rate limit, timeout, unindexed library) show an inline banner in the search screen with a one-tap **"Switch to Normal Search"** button (keeping the user's typed query intact).
  - **Background item-sync failures** update Settings status and a non-intrusive status indicator without hijacking active searches.

### Interaction with Filters & Sort
- **Strict SQL pre-filter invariant (no FTS5 `MATCH`):** Sidebar category, `Others` (`All` / `Others only` tabs), Collection scope, and Advanced Filters (category, type, explicitly selected keyword chips, date range) narrow the SQLite candidate IDs **before** vector scoring. The submitted free-text query is **never** passed to FTS5 `MATCH` in Vector Search mode, ensuring conceptually relevant items with zero overlapping query words still rank.
- While viewing submitted **Vector Search** results, items sort by **cosine similarity descending** (deterministic `id ASC` tie-breaker). When the search input is empty, existing sort options (`Newest`, `Oldest`, `Alphabetical`) apply as usual.

> [!NOTE]
> Hybrid/RRF fusion is intentionally **out of scope** for V2 to match the confirmed toggle decision. Because Normal (FTS5) and Vector search remain cleanly isolated behind separate paths, Hybrid/RRF can be added later without schema changes if desired.

## 4. API Providers, Presets & Key Security

### Built-In Provider Presets

| Preset | Default Model ID | Default Dims | Selectable Dims | Context Limit | Pricing (Input Tokens) | API Specifics |
| --- | --- | --- | --- | --- | --- | --- |
| **Google Gemini (Default)** | `gemini-embedding-2` | **768** | `768` / `1536` / `3072` | 8,192 | **$0.20 / 1M text tokens** (Batch: $0.10 / 1M) | Editable model ID (also supports `gemini-embedding-001` at `$0.15/1M`); `outputDimensionality` + asymmetric `RETRIEVAL_DOCUMENT` / `RETRIEVAL_QUERY` task types; **verify multi-input batching in Stage 0** |
| **OpenAI** | `text-embedding-3-small` | **512** | `512` / `768` / `1536` | 8,192 | **$0.02 / 1M tokens** (Batch: $0.01 / 1M) | `POST /v1/embeddings` with `dimensions` param (Matryoshka truncation) |
| **Custom (OpenAI-Compatible)** | User-entered | Auto / optional | User-entered | Provider-dependent | Varies / Free (self-hosted) | Configurable Base URL (e.g., Ollama, LM Studio, OpenRouter, LiteLLM, proxy), Model ID, optional `dimensions`, **optional API key**, and **Strict / Balanced / Broad** threshold preset |

> [!TIP]
> **Cost perspective (Google Gemini `gemini-embedding-2`):**
> A typical item (`name` + `description` + `keywords`) is ~30–60 tokens.
> - **1,000 items** ≈ 45,000 tokens → **~$0.009** (under one cent; OpenAI `text-embedding-3-small` is ~$0.0009).
> - **1,000 submitted vector searches** (~10 tokens each) → **~$0.002** (OpenAI is ~$0.0002).

### Pluggable `EmbeddingApiAdapter` & Validation
- Single interface (`embedDocuments(texts, signal)` + `embedQuery(text, signal)` + `testConnection()`) with implementations sequenced as **Google Gemini first** (Stage 2a), followed by **OpenAI / Custom OpenAI-Compatible** (Stage 2b).
- **Gemini 2 multi-input gotcha (critical for Stage 0):** Unlike OpenAI's array `input` or `gemini-embedding-001`, passing multiple inputs in a single `gemini-embedding-2` `embedContent` call produces a **single aggregated embedding** rather than separate per-item vectors. Because Gemini is the first provider, Stage 0 must verify `batchEmbedContents` per-item behavior vs. bounded parallel `embedContent` requests for `gemini-embedding-2` before Stage 2a begins.
- **Strict vector response validation (all adapters, critical for Custom):** Before storing or scoring any returned vector, verify it is a non-empty numeric array, every value is finite (reject `NaN`, `Infinity`, `-Infinity`), and its length matches the configured `dimensions` (or locks consistently when `Custom` uses `auto` dimensions).
- Every configuration maps to a unique `model_key`:
  - e.g., `gemini:gemini-embedding-2:768`
  - e.g., `openai:text-embedding-3-small:512`
  - e.g., `custom:<baseUrlHash>:<modelId>:<dims|'auto'>`
- Switching preset, base URL, model ID, or output dimensions changes `model_key`, immediately invalidates in-memory vector and query caches, and ensures incompatible vector spaces are **never** compared.
- **API key rotation does not invalidate embeddings:** Updating *only* the API key while `(provider, baseUrl, modelId, dimensions)` remain unchanged preserves `model_key`, keeps all stored embeddings and in-memory caches intact, clears any `401`/`403` auth pause, and revalidates authentication without triggering re-indexing.

### Security, Privacy & Key Lifecycle Rules (BYOK via `expo-secure-store`)
- Store the API key **only** in **`expo-secure-store`** (Android Keystore / iOS Keychain) — never pass `requireAuthentication: true` so it stays 100% Expo Go compatible. Treat this as OS-level local secret storage, not absolute protection on rooted or compromised devices.
- **Web caveat:** `expo-secure-store` does not support web; on web, keep the key in session memory only and show a concise notice.
- **One-time consent before first request:** Show a clear explanation of which fields are sent (`name`, `description`, `keywords`; never `url`), which provider receives them, and that API costs are billed to the user's provider account before running the first sync or query.
- **Key removal & embedding deletion:**
  - Removing an API key pauses the sync queue immediately without deleting the user's library or existing embeddings.
  - Provide a **"Delete all local embeddings"** action in Settings that wipes `item_embeddings`, clears the in-memory `VectorIndex` and query caches, and cancels any queued jobs.
- **Never:**
  - Store API keys in SQLite `preferences` or include them in JSON/PDF/DOCX exports (`export-repository.ts`).
  - Hardcode keys in `app.json`, `EXPO_PUBLIC_*`, or source code.
  - Log `x-goog-api-key` headers, `Authorization` headers, raw keys, or raw provider error response bodies in toasts, logs, or diagnostic exports.
- **Validate Custom Base URL:** Require `https://` by default (optionally allow `http://` only for LAN/local testing with a clear warning).

## 5. Local Vector Storage & Index

Vectors are stored locally inside `knowledgestore.db` (`BLOB` column) and searched on-device — no hosted vector DB required.

### Storage Footprint Math (`Float32` = 4 bytes/dim)

| Library Size | 768-dim (`Gemini` default) | 512-dim (`OpenAI` default) | 1,536-dim (`Gemini` / `OpenAI` high-dim) |
| --- | --- | --- | --- |
| 500 items | **1.54 MB** | **1.02 MB** | 3.07 MB |
| 1,000 items | **3.07 MB** | **2.05 MB** | 6.14 MB |
| 5,000 items | **15.36 MB** | **10.24 MB** | 30.72 MB |
| 10,000 items | **30.72 MB** | **20.48 MB** | 61.44 MB |

*(SQLite adds ~10–15% page/metadata overhead.)*

### `VectorIndex` Adapter (`BlobVectorIndex`)
- **Explicit little-endian `DataView` serialization:** Encode and decode `Float32` BLOBs using `DataView.setFloat32(..., true)` / `DataView.getFloat32(..., true)` rather than relying on host CPU endianness, guaranteeing deterministic byte representation across Node 24 tests and mobile devices.
- **Repository-level active-model consistency invariant:** `BlobVectorIndex` and `embeddingRepository` only load and score `status = 'ready'` rows matching the currently active `(model_key, dimensions)`. Stale-model embeddings are excluded at the SQL query boundary and never enter candidate scoring before or during a rebuild.
- **Pure-TS typed-array scan:** Load L2-normalized `Float32Array` vectors (lazy, chunked in batches of 500 rows on first vector search) into an in-memory cache keyed by `model_key` and `dimensions`.
- **SQL pre-filtering first (no FTS5):** Query SQLite for matching candidate item IDs using structured filters only (category, `Others` tab, collection, type, selected keyword chips, date range), then score only those candidates via dot product.
- **Incremental cache maintenance & invalidation:** Update/evict individual entries on embed/edit/delete; clear the entire in-memory index and query LRU cache immediately on `model_key` change or **"Delete all local embeddings"**.
- **Scale headroom:** Targeted for personal libraries up to ~10k items with zero native extensions and full Node 24 `node:sqlite` testability; verify load and scan latency with synthetic 1k and 5k vector checks in Stage 5. Keeping `VectorIndex` behind an interface leaves `sqlite-vec` (`vec0`) as a clean future upgrade path if real-world libraries outgrow pure-TS scanning.

## 6. Target Architecture & Layer Boundaries

Zero SQL and zero `fetch()` calls inside UI components:

```mermaid
flowchart TD
    UI["Presentation Layer (Home, CollectionDetail, Settings, SearchBar)"]
    Store["UI Coordinator (libraryStore + searchStore)"]
    VecSearch["Vector Search Service (src/domain/vector-search.ts)"]
    Queue["Foreground Embedding Sync Queue (src/services/embedding/sync-queue.ts)"]
    Api["EmbeddingApiAdapter (Gemini / OpenAI / Custom OpenAI-Compatible)"]
    Secrets["Secret Store (expo-secure-store on native)"]
    Index["VectorIndex Interface (BlobVectorIndex)"]
    Repo["Repositories (itemRepository, embeddingRepository, preferencesRepository)"]
    DB["SQLite v4 (items + items_fts + item_embeddings)"]

    UI --> Store
    UI --> VecSearch
    UI --> Queue
    VecSearch --> Api
    VecSearch --> Index
    VecSearch --> Repo
    Queue --> Api
    Queue --> Index
    Queue --> Repo
    Queue --> Store
    Api --> Secrets
    Repo --> DB
    Index --> DB
```

### Canonical Input Text, Deterministic Truncation & Content Hash
Built deterministically from `name`, `description`, and `keywords` only (matching `items_fts`; excluding `url`, `category_id`, and `type_id`):

```text
Name: <trimmed name>
Description: <trimmed description, omitted if empty>
Keywords: <sorted, lowercased, comma-separated unique keywords, omitted if empty>
```

- **Truncate deterministically *before* hashing:** Apply a deterministic character-cap guard (e.g., max 6,000 chars, avoiding client-side tokenizer bloat) and reject empty strings **before** hashing, so `contentHash` always represents the exact payload sent to the API:

```text
truncatedCanonicalText = truncateCanonicalInput(canonicalText, maxChars)
contentHash = hash(modelKey + "\n" + truncatedCanonicalText)
```

- **Context-length safety:** If a provider still returns a context-length `400` error (for dense non-ASCII or code-heavy text), classify it cleanly as `failed` with a sanitized message rather than burning retries.

## 7. Database Schema & Migration v4

Bump `LATEST_SCHEMA_VERSION` from **`3`** to **`4`** in `src/data/database/migrations.ts`. All existing V1–V3 tables and data remain untouched.

```sql
CREATE TABLE IF NOT EXISTS item_embeddings (
  item_id TEXT PRIMARY KEY NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  model_key TEXT NOT NULL CHECK (length(trim(model_key)) > 0),
  dimensions INTEGER NOT NULL CHECK (dimensions > 0),
  content_hash TEXT NOT NULL CHECK (length(trim(content_hash)) > 0),
  vector BLOB,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'ready', 'failed')),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  last_error TEXT,
  next_retry_at TEXT,
  updated_at TEXT NOT NULL,
  CHECK (
    (status = 'ready' AND vector IS NOT NULL AND length(vector) = dimensions * 4)
    OR (status IN ('pending', 'failed') AND vector IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_item_embeddings_status_retry
  ON item_embeddings(status, next_retry_at, updated_at ASC);

CREATE INDEX IF NOT EXISTS idx_item_embeddings_model_status
  ON item_embeddings(model_key, status);
```

### Schema & Backup Notes
- **One active model per item (V2 scope):** `item_id TEXT PRIMARY KEY` intentionally stores one active embedding space per library in V2. Switching providers, models, or dimensions invalidates the previous `model_key` space and requires a rebuild; repository queries enforce that only rows matching the active `(model_key, dimensions)` are ever scored.
- **Tightened status invariant:** `pending` and `failed` rows must always have `vector IS NULL`, preventing stale vectors from ever lingering alongside non-ready states.
- **Extend `SqlBindValue`** in `src/data/database/executor.ts` with `Uint8Array` so BLOB vectors bind natively in both `expo-sqlite` ~58.0.20 and Node 24 `node:sqlite`.
- **Store L2-normalized little-endian `Float32` bytes:** Essential because truncated Matryoshka vectors are not always guaranteed to be unit-normalized across all providers and custom models.
- **No blocking migration work:** Existing items are not inserted during Migration v4. When Vector Search is enabled and configured, the backfill scanner discovers missing, stale-`model_key`, pending, and retry-eligible rows via a SQL `LEFT JOIN`.
- **Exclude from backups:** `item_embeddings` is excluded from `ExportPayload` (`src/data/repositories/export-repository.ts`) — vectors are derived and regenerable. API keys and raw provider errors are never in SQLite or exports.
- **Non-secret preferences keys** (stored in existing `preferences` table): `vector_search_enabled`, `vector_search_consent_accepted`, `search_mode` (`'normal' | 'vector'`), `embedding_provider` (`'gemini' | 'openai' | 'custom'`, default `'gemini'`), `embedding_model_id` (default `'gemini-embedding-2'`), `embedding_dimensions` (default `768`), `embedding_custom_base_url`, `embedding_custom_threshold_preset` (`'strict' | 'balanced' | 'broad'`).

## 8. Lifecycle, Error Handling & Efficiency

### Core Operations

| Requirement | Concrete Design |
| --- | --- |
| **Enable / Disable Vector Search** | Disabling `vector_search_enabled` is strictly non-destructive: stops accepting new embedding jobs, pauses the sync queue, reverts search UI to Normal Search, and **preserves** existing SQLite embeddings, the stored API key, and provider config. Re-enabling resumes indexing cleanly from persisted SQLite state without forcing a rebuild. |
| **Create item** | Save item + keywords + `items_fts` synchronously in one transaction (never wait for API). When Vector Search is enabled, mark row `status = 'pending'`, `vector = NULL` and enqueue on the foreground sync worker. |
| **Update item** | Compute new `content_hash` from truncated `(name, description, keywords)` + `model_key`. **If `existing.content_hash === newHash && existing.model_key === activeModelKey && existing.status === 'ready'`: do nothing** (0 API calls on URL-only, category-only, type-only, or no-op edits!). If changed, set `status = 'pending'`, `vector = NULL`, reset `retry_count = 0`, `last_error = NULL`, `next_retry_at = NULL`, and enqueue. |
| **Delete item** | `ON DELETE CASCADE` removes `item_embeddings` inside `itemRepository.delete()`. Immediately evict `itemId` from the in-memory `VectorIndex` cache and drop any queued job for it. |
| **Foreground-only sync lifecycle** | Process pending jobs while the app is active in the foreground. Pause safely when `AppState` transitions away from `active` or `expo-network` reports offline. Persist all job state in SQLite so interrupted runs recover cleanly and auto-resume on foreground/reconnect. |
| **Batched backfill & rate control** | Single-flight worker with bounded concurrency and batch size (e.g., 20–50 items per request with max-char cap, or bounded parallel `embedContent` calls if Stage 0 requires it for Gemini 2) to avoid memory spikes and API bursts on large libraries. Notify `searchStore` / bump `dataVersion` on successful writes so newly indexed items are immediately searchable. |
| **Avoid duplicate / stale writes** | Single-flight queue deduplicates `itemId`s. **Race-condition guard:** re-read current item's canonical hash and active `model_key` before saving a returned vector — silently discard if the user edited, deleted, or switched providers while the request was in flight. |
| **Query efficiency** | Vector query API fires **only on Search / Enter submit**. In-memory LRU cache (last 50–100 normalized queries keyed by `model_key`), `AbortController` to cancel superseded requests, monotonic `requestId` guard to discard stale responses, and local re-scoring when filters/data change. |
| **Provider / model switch vs. key rotation** | Changing provider, base URL, model ID, or dimensions updates `model_key`, clears in-memory vector + query caches immediately, and shows a delta-based rebuild preview. Rotating *only* the API key for the same `model_key` preserves all embeddings and caches and simply revalidates auth. |
| **Delta-based cost preview** | Index status and rebuild previews distinguish **already indexed (active model)** from the actionable delta: **unindexed items** + **content-changed items** + **model-changed items**, estimating tokens/cost only for items that will actually be sent to the API. |

### Error-to-Status Transition Matrix (`item_embeddings.status`)

| Error Condition | DB `status` | Queue / Retry Behavior |
| --- | --- | --- |
| **Offline / network drop** | `pending` | Queue paused; `retry_count` unchanged; auto-resumes on reconnect. |
| **`401` / `403` auth error** | `pending` | Queue paused immediately; Settings prompts *"Check API key"*; resumes after key update/test. |
| **`429` rate limit** | `pending` | Retry scheduled honoring `Retry-After` header or exponential backoff. |
| **`5xx` / timeout** | `pending` | Retry scheduled (30s → 2m → 10m → 1h, max 5 auto-retries). |
| **Invalid input / context-length `400`** | `failed` | Terminal until user fixes item/config and taps **Retry failed**. |
| **Invalid vector (`NaN`, `Infinity`) / dim mismatch** | `failed` | Terminal until user fixes provider/config and taps **Retry failed**. |
| **Max automatic retries reached** | `failed` | Terminal until user taps **Retry failed** (resets `retry_count = 0`, `status = 'pending'`). |

## 9. Phased Implementation Plan

### Stage 0: API Verification & Threshold Calibration (Small Spike — Gemini First)
- Verify current live model IDs, supported dimensions, pricing, and request/response shapes against official provider docs — starting with **Google Gemini** (`gemini-embedding-2`, `outputDimensionality: 768`, asymmetric `RETRIEVAL_DOCUMENT` / `RETRIEVAL_QUERY` task types), then **OpenAI** (`text-embedding-3-small`, `dimensions: 512`) and **Custom OpenAI-Compatible** payloads.
- **Explicitly verify `gemini-embedding-2` batching first:** Confirm whether `batchEmbedContents` returns individual per-item embeddings for `gemini-embedding-2` (avoiding single-request multi-input aggregation), or whether Gemini backfill should use bounded parallel `embedContent` calls.
- Score ~40–60 realistic `KnowledgeStore` items against ~25 queries covering conceptual matches (including zero-word-overlap pairs), exact titles, borderline partial matches, and unrelated negative queries.
- Calibrate default `minScore` thresholds per preset (Gemini 768 first, then OpenAI 512) plus the `Strict` / `Balanced` / `Broad` values for Custom providers, and confirm batch size + timeout values (`8–10s` query, `25s` batch).

### Stage 1: Database Schema v4, `VectorIndex` & Embedding Repository
**Files to add/update:**
- `src/data/database/executor.ts` — extend `SqlBindValue` with `Uint8Array`.
- `src/data/database/migrations.ts` — bump `LATEST_SCHEMA_VERSION = 4`, add transactional `item_embeddings` table (with tightened `CHECK` constraint enforcing `vector IS NULL` on `pending`/`failed`) + indexes.
- `src/data/database/client.ts` — optionally include embedding status counts in `DatabaseDiagnostics` (zero secrets/raw errors).
- `src/utils/hash.ts` — `canonicalizeItemForEmbedding()`, deterministic truncation *before* hashing, `buildEmbeddingModelKey()`, pure-TS deterministic hash.
- `src/utils/vector.ts` — explicit little-endian `DataView` `float32ToBytes()` / `bytesToFloat32()`, `validateVector()` (finite + expected length), `l2Normalize()`, `dotProduct()`.
- `src/data/repositories/types.ts` — add `EmbeddingRecord`, `EmbeddingStatus`, `EmbeddingRepository`, `EmbeddingDeltaBreakdown`, `SearchMode` (`'normal' | 'vector'`), `EmbeddingProviderId` (`'gemini' | 'openai' | 'custom'`), `CustomThresholdPreset`.
- `src/data/repositories/embedding-repository.ts` — upsert pending/ready/failed rows, stale-hash lookup, active-`model_key` filtered ready-vector reads, pending/retry batch query, delta breakdown counts (already indexed / unindexed / content-changed / model-changed), manual retry reset (`retryFailed()`), reset/clear for rebuild, and full wipe (`deleteAll()`).
- `src/data/repositories/index.ts` — wire `embeddings` into `createRepositories()`.
- `src/data/repositories/item-repository.ts` — mark embedding pending (`vector = NULL`) only when canonical content hash changes; extract reusable **structured-filter-only** SQL candidate builder shared by `query()` and vector candidate pre-filtering (explicitly excluding FTS5 `MATCH` in vector mode, while leaving Normal search semantics **100% unchanged**).
- `src/data/repositories/vector-index.ts` — `VectorIndex` interface + `BlobVectorIndex` (lazy chunked load strictly scoped to active `(model_key, dimensions)`, incremental upsert/remove, full invalidation on config change or delete-all, candidate-scoped top-K dot-product scan).
- `src/utils/utils.test.ts` & `src/data/repositories/repositories.test.ts` — Node 24 SQLite tests for v3→v4 migration, tightened `CHECK` constraint enforcement, post-truncation hash determinism, `DataView` BLOB round-trip, `NaN`/`Infinity`/dim validation, L2 norm, `ON DELETE CASCADE`, hash skip (URL/category/type edits), hash invalidation (name/desc/keyword edits), **repository-level active `model_key`/`dimensions` consistency invariant**, delta breakdown counts, and `minScore` thresholding.

### Stage 2: API Adapters, Secure Key Storage & Foreground Sync Queue
**Packages (installed via `npx @expo/agent-cli install` — both included in Expo Go on SDK 58):**
- `expo-secure-store` (~58.0.4)
- `expo-network` (~58.0.6)

**Stage 2a — Core Pipeline + Google Gemini Adapter (First Provider):**
- `src/services/embedding/types.ts` — `EmbeddingApiAdapter`, `EmbeddingProviderConfig`, `EmbeddingErrorKind` (`'offline' | 'auth' | 'rate_limit' | 'timeout' | 'server' | 'bad_request' | 'context_length' | 'invalid_vector'`), `SyncStatus`.
- `src/services/embedding/secret-store.ts` — wraps `expo-secure-store` on native (safe session-memory fallback on web; never logs keys).
- `src/services/embedding/adapters/gemini.ts` — handles **Google Gemini** (`embedContent` + Stage 0–verified batching path for `gemini-embedding-2` / `gemini-embedding-001`, `outputDimensionality`, `RETRIEVAL_DOCUMENT` / `RETRIEVAL_QUERY` task types, `Retry-After` / error classification, strict finite/dimension vector validation).
- `src/services/embedding/query-cache.ts` — in-memory LRU cache keyed by `(modelKey, normalizedQuery)`, invalidated on `model_key` change or delete-all (preserved on API key rotation).
- `src/services/embedding/sync-queue.ts` — single-flight, foreground-safe batched worker persisted in SQLite with deduplication, race-condition hash + `model_key` re-check, exact error-to-status transitions (`pending` vs. `failed`), immediate pause on `401`/`403`, key removal, or feature disable, `AppState` + `expo-network` pause/resume lifecycle, live progress emitter, and `dataVersion`/UI refresh notification on successful writes.
- `src/store/search-store.ts` — lightweight Zustand coordinator (`vectorSearchEnabled`, `consentAccepted`, `searchMode`, `providerConfig`, `hasApiKey`, `syncStatus`, `pausedReason`, `lastSyncError`, delta/status counts).
- `src/domain/models.ts` & `src/data/repositories/preferences-repository.ts` — persist non-secret embedding settings (defaulting to `gemini` / `gemini-embedding-2` / `768`).
- Hook item create/update/delete actions (outside repositories) to nudge `syncQueue.enqueue()` / evict cache entries.

**Stage 2b — OpenAI & Custom OpenAI-Compatible Adapter:**
- `src/services/embedding/adapters/openai.ts` — handles both **OpenAI** and **Custom OpenAI-Compatible** endpoints (optional key, optional `dimensions`, `Retry-After` parsing, safe URL validation, context-length error classification, strict finite/dimension vector validation).
- `src/services/embedding/adapters/index.ts` — adapter factory + preset definitions (`Gemini`, `OpenAI`, `Custom`, defaulting to `Gemini`).

### Stage 3: Toggle & Submit-Only Vector Search UI (Home + Collection Detail)
**Files to add/update:**
- `src/domain/vector-search.ts` — runs vector query embedding (with LRU cache + `AbortController`) + structured-only SQL candidate pre-filtering (zero FTS5 `MATCH`) + `BlobVectorIndex` top-K scoring + preset/`Custom` `minScore` filtering + cached-vector local re-scoring on filter/`dataVersion` changes.
- `src/screens/home/search-bar.tsx` — add:
  - Compact `Normal` / `Vector` mode toggle (shown only when Vector Search is enabled and configured).
  - In `vector` mode: keyboard `onSubmitEditing` + inline search submit button (alongside clear `×`); hint when text changed since last submit; subtle inline spinner while query embedding is in flight.
  - In `normal` mode: **exact existing behavior unchanged**.
- `src/screens/home/index.tsx` — keep existing Normal FTS5 path untouched; add Vector Search path with monotonic `requestId` guard, empty/unsubmitted/query-error states (distinct from background sync status), and one-tap **"Switch to Normal Search"** fallback banner.
- `src/screens/collection-detail/index.tsx` — reuse the exact same `SearchBar` toggle and `vector-search.ts` scoped by `collectionId`.

### Stage 4: Settings UI — BYOK, Provider Presets, Consent & Index Controls
**Files to update:**
- `src/screens/settings/index.tsx` — add a **Vector Search** section card matching existing `SettingsSectionCard` / `SegmentedControl` design:
  - Enable / Disable toggle (non-destructive pause/resume) with one-time explicit privacy & billing consent prompt (*"Sends item name, description, and keywords to your chosen API. URLs and API keys are never sent or exported. Usage is billed to your provider account."*).
  - Provider preset selector: **`Gemini` / `OpenAI` / `Custom`** (default: `Gemini`).
  - Provider fields: Model ID (with preset default), Output Dimensions selector (`768` / `1536` / `3072` for Gemini; `512` / `768` / `1536` for OpenAI; custom for Custom), Base URL (for `Custom`, enforcing HTTPS or explicit LAN warning), and **Match Sensitivity** (`Strict` / `Balanced` / `Broad`) when `Custom` is selected.
  - Clear notice when switching provider/model/dimensions that re-indexing the library is required and may incur API costs (while clarifying that replacing only the API key keeps existing embeddings).
  - Masked API key input (`secureTextEntry`, optional for `Custom`) + **Test connection** button + **Remove key** action (pauses sync without deleting items or embeddings).
  - Default Search Mode (`Normal` / `Vector`).
  - Index status & delta-based cost preview (`142 indexed · 2 new · 1 updated · 0 model-changed · 0 failed` with token/cost estimate for only the items needing embedding).
  - Controls: **Sync now**, **Retry failed**, **Rebuild index** (with `ConfirmDialog`), **Delete all local embeddings** (with `ConfirmDialog`, clearing DB + in-memory cache + queue), and clear inline banners for `offline` / `invalid API key` / `rate limited`.

### Stage 5: Hardening, Verification & Device QA
- Automated checks:
  - `npx @expo/agent-cli typecheck`
  - `npx tsc -p tsconfig.test.json --noEmit`
  - `npm test` (mocked `EmbeddingApiAdapter` end-to-end: create → batch sync → UI refresh notification → edit URL only [0 API calls] → edit description [re-embed] → mid-flight edit & config-switch races → **API key rotation preserves embeddings & caches [0 re-embeds]** → **disable/re-enable preserves DB embeddings, key & config** → exact `pending` vs. `failed` transitions [`offline`, `401`, `429`, `5xx`, max retries, `context_length`, `invalid_vector`] + manual **Retry failed** → delete cascade → **active `model_key`/`dimensions` repository invariant & stale-model exclusion** → **zero-word-overlap semantic match** → `minScore` threshold & `Custom` presets → delete-all-embeddings wipe → secret & raw error absent from `ExportPayload` → Normal search unchanged)
  - Synthetic scale sanity test: measure initial load and top-K scan latency for **1,000** and **5,000** vectors.
  - `npx @expo/agent-cli lint` (if ESLint is configured)
  - `npx @expo/agent-cli status` (confirm Expo Go compatibility remains intact)
- Manual on-device QA matrix:
  - Disabled / fresh install: 100% offline, zero UI clutter, Normal search identical to V1.
  - Configure Gemini (and OpenAI / Custom) key → accept consent → **Test connection** → backfill existing library (background/kill & reopen mid-sync → resumes cleanly from SQLite).
  - Disable Vector Search → verify queue pauses, Normal search works, and re-enabling resumes without re-embedding already-indexed items.
  - Replace API key for the same provider/model → verify 0 re-embeds triggered and search continues working.
  - Airplane mode: create/edit/delete items & use Normal search seamlessly; Vector search shows clear offline banner + **"Switch to Normal Search"**; reconnect → pending items auto-sync and become searchable without restarting.
  - Vector search typing: confirm **0 API calls while typing**; fires **only on Enter/Search tap**; re-submitting same query hits LRU cache (0 API calls); changing filter after submit re-scores locally (0 API calls).
  - Edit only URL or category → 0 API calls fired.
  - Conceptual query with zero shared words (`"Games that improve logical thinking"`) → finds `Brain Training Puzzle Games`.
  - Unrelated gibberish query → returns empty state (threshold verified).
  - Invalid API key → queue pauses immediately after first `401` with clear Settings banner; removing key pauses queue without touching library items.
  - Delete all local embeddings → verify `item_embeddings`, memory cache, and pending queue are empty.
  - Export JSON → verify neither `item_embeddings`, API key, nor raw provider errors are present.

## 10. Explicitly Out of Scope for V2 Vector Search

- **Hybrid / RRF fusion** (Normal and Vector search remain separate modes behind a toggle).
- **Multi-model simultaneous storage** (one active embedding model configuration per library in V2).
- **Native background task daemons** (sync runs while the app is active and resumes from SQLite state).
- **On-device embedding models** (using BYOK API embeddings instead).
- **Image / multimodal embeddings** for `item_images` (schema v3) — future enhancement (pairs naturally with `gemini-embedding-2`).
- **AI chat / RAG personal library assistant** — separate future milestone.
- **Cloud vector DB / syncing or exporting embeddings**.
- **Native `sqlite-vec` (`vec0`) migration** — deferred unless real-device profiling shows pure-TS scanning is insufficient.