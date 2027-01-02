import { OTHERS_CATEGORY_ID } from '@/domain/models';
import type { DatabaseExecutor } from './executor';
import { seedPredefinedData } from './seed';

export const LATEST_SCHEMA_VERSION = 4;

type Migration = {
  version: number;
  up: (tx: DatabaseExecutor) => Promise<void>;
};

const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    async up(tx) {
      await tx.exec(`
        CREATE TABLE IF NOT EXISTS categories (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL CHECK (length(trim(name)) > 0),
          normalized_name TEXT NOT NULL UNIQUE CHECK (length(trim(normalized_name)) > 0),
          description TEXT,
          parent_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
          is_predefined INTEGER NOT NULL DEFAULT 0 CHECK (is_predefined IN (0, 1)),
          is_fallback INTEGER NOT NULL DEFAULT 0 CHECK (is_fallback IN (0, 1)),
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          CHECK (parent_id IS NULL OR parent_id = '${OTHERS_CATEGORY_ID}')
        );

        CREATE TABLE IF NOT EXISTS types (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL CHECK (length(trim(name)) > 0),
          normalized_name TEXT NOT NULL UNIQUE CHECK (length(trim(normalized_name)) > 0),
          is_predefined INTEGER NOT NULL DEFAULT 0 CHECK (is_predefined IN (0, 1)),
          is_fallback INTEGER NOT NULL DEFAULT 0 CHECK (is_fallback IN (0, 1)),
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS items (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL CHECK (length(trim(name)) > 0),
          type_id TEXT NOT NULL REFERENCES types(id) ON DELETE RESTRICT,
          category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
          description TEXT,
          url TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS keywords (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL CHECK (length(trim(name)) > 0),
          normalized_name TEXT NOT NULL UNIQUE CHECK (length(trim(normalized_name)) > 0)
        );

        CREATE TABLE IF NOT EXISTS item_keywords (
          item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
          keyword_id TEXT NOT NULL REFERENCES keywords(id) ON DELETE CASCADE,
          PRIMARY KEY (item_id, keyword_id)
        );

        CREATE TABLE IF NOT EXISTS preferences (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_categories_parent_id
          ON categories(parent_id);

        CREATE INDEX IF NOT EXISTS idx_items_category_id
          ON items(category_id);

        CREATE INDEX IF NOT EXISTS idx_items_type_id
          ON items(type_id);

        CREATE INDEX IF NOT EXISTS idx_items_created_at_id
          ON items(created_at DESC, id ASC);

        CREATE INDEX IF NOT EXISTS idx_item_keywords_keyword_id
          ON item_keywords(keyword_id);

        CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
          item_id UNINDEXED,
          name,
          description,
          keywords_text,
          tokenize = 'unicode61'
        );
      `);

      await seedPredefinedData(tx);
    },
  },
  {
    version: 2,
    async up(tx) {
      await tx.exec(`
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
      `);
    },
  },
  {
    version: 3,
    async up(tx) {
      await tx.exec(`
        CREATE TABLE IF NOT EXISTS item_images (
          id TEXT PRIMARY KEY NOT NULL,
          item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
          file_path TEXT NOT NULL CHECK (length(trim(file_path)) > 0),
          mime_type TEXT,
          width INTEGER,
          height INTEGER,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_item_images_item_order
          ON item_images(item_id, sort_order ASC, created_at ASC, id ASC);
      `);
    },
  },
  {
    version: 4,
    async up(tx) {
      await tx.exec(`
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
      `);
    },
  },
];

/**
 * Reads `PRAGMA user_version` and applies pending migrations inside explicit
 * transactions so any failure rolls back cleanly without partial schema state.
 */
export async function runMigrations(executor: DatabaseExecutor): Promise<number> {
  const versionRow = await executor.getFirst<{ user_version: number }>(
    'PRAGMA user_version;'
  );

  if (versionRow === null) {
    throw new Error('Could not read the database schema version.');
  }

  const currentVersion = versionRow.user_version;

  if (currentVersion > LATEST_SCHEMA_VERSION) {
    throw new Error(
      `Database schema version (${currentVersion}) is newer than this app supports (${LATEST_SCHEMA_VERSION}).`
    );
  }

  if (currentVersion === LATEST_SCHEMA_VERSION) {
    return currentVersion;
  }

  const pendingMigrations = MIGRATIONS.filter(
    (migration) => migration.version > currentVersion
  ).sort((a, b) => a.version - b.version);

  for (const migration of pendingMigrations) {
    await executor.withTransaction(async (tx) => {
      await migration.up(tx);
      await tx.exec(`PRAGMA user_version = ${migration.version};`);
    });
  }

  return LATEST_SCHEMA_VERSION;
}
