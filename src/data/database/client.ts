import * as SQLite from 'expo-sqlite';

import {
  createExpoSQLiteExecutor,
  type DatabaseExecutor,
} from './executor';
import { runMigrations } from './migrations';

export const DATABASE_NAME = 'knowledgestore.db';

export type DatabaseDiagnostics = {
  databaseName: string;
  userVersion: number;
  foreignKeysEnabled: boolean;
  ftsAvailable: boolean;
  categoryCount: number;
  typeCount: number;
  itemCount: number;
  collectionCount: number;
  collectionItemCount: number;
  embeddingCounts: {
    ready: number;
    pending: number;
    failed: number;
  };
};

let activeDatabase: SQLite.SQLiteDatabase | null = null;
let activeExecutor: DatabaseExecutor | null = null;
let initPromise: Promise<DatabaseExecutor> | null = null;

async function openAndInitializeDatabase(): Promise<DatabaseExecutor> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  const executor = createExpoSQLiteExecutor(db);

  try {
    // Connection-level pragmas must be applied outside migration transactions.
    await executor.exec('PRAGMA journal_mode = WAL;');
    await executor.exec('PRAGMA foreign_keys = ON;');

    await runMigrations(executor);

    activeDatabase = db;
    activeExecutor = executor;
    return executor;
  } catch (error) {
    activeDatabase = null;
    activeExecutor = null;
    try {
      await db.closeAsync();
    } catch {
      // Preserve the original initialization error.
    }
    throw error;
  }
}

/**
 * Opens, configures, migrates, and seeds the local SQLite database.
 * Concurrent calls share a single promise; failures clear cached state so retry works cleanly.
 */
export function initializeDatabase(): Promise<DatabaseExecutor> {
  if (activeExecutor) {
    return Promise.resolve(activeExecutor);
  }

  if (!initPromise) {
    initPromise = openAndInitializeDatabase().catch((error) => {
      initPromise = null;
      throw error;
    });
  }

  return initPromise;
}

/**
 * Returns the initialized query executor or throws if called before bootstrap succeeds.
 */
export function getDatabaseExecutor(): DatabaseExecutor {
  if (!activeExecutor) {
    throw new Error(
      'Database has not been initialized. Ensure initializeDatabase() resolves before querying.'
    );
  }

  return activeExecutor;
}

/**
 * Closes the active database connection and resets initialization state.
 */
export async function closeDatabase(): Promise<void> {
  const db = activeDatabase;
  activeDatabase = null;
  activeExecutor = null;
  initPromise = null;

  if (db) {
    await db.closeAsync();
  }
}

/**
 * Reads lightweight schema and seed diagnostics without exposing SQL to UI components.
 */
export async function getDatabaseDiagnostics(): Promise<DatabaseDiagnostics> {
  const executor = getDatabaseExecutor();

  const [
    versionRow,
    fkRow,
    ftsRow,
    categoryRow,
    typeRow,
    itemRow,
    collectionRow,
    collectionItemRow,
    embeddingRows,
  ] = await Promise.all([
      executor.getFirst<{ user_version: number }>('PRAGMA user_version;'),
      executor.getFirst<{ foreign_keys: number }>('PRAGMA foreign_keys;'),
      executor.getFirst<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'items_fts';"
      ),
      executor.getFirst<{ count: number }>(
        'SELECT COUNT(*) AS count FROM categories;'
      ),
      executor.getFirst<{ count: number }>(
        'SELECT COUNT(*) AS count FROM types;'
      ),
      executor.getFirst<{ count: number }>(
        'SELECT COUNT(*) AS count FROM items;'
      ),
      executor.getFirst<{ count: number }>(
        'SELECT COUNT(*) AS count FROM collections;'
      ),
      executor.getFirst<{ count: number }>(
        'SELECT COUNT(*) AS count FROM collection_items;'
      ),
      executor.getAll<{ status: string; count: number }>(
        'SELECT status, COUNT(*) AS count FROM item_embeddings GROUP BY status;'
      ),
    ]);

  const embeddingCounts = { ready: 0, pending: 0, failed: 0 };
  for (const row of embeddingRows) {
    if (row.status === 'ready') embeddingCounts.ready = row.count;
    else if (row.status === 'pending') embeddingCounts.pending = row.count;
    else if (row.status === 'failed') embeddingCounts.failed = row.count;
  }

  return {
    databaseName: DATABASE_NAME,
    userVersion: versionRow?.user_version ?? 0,
    foreignKeysEnabled: fkRow?.foreign_keys === 1,
    ftsAvailable: ftsRow !== null,
    categoryCount: categoryRow?.count ?? 0,
    typeCount: typeRow?.count ?? 0,
    itemCount: itemRow?.count ?? 0,
    collectionCount: collectionRow?.count ?? 0,
    collectionItemCount: collectionItemRow?.count ?? 0,
    embeddingCounts,
  };
}
