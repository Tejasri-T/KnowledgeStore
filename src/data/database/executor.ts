import type { SQLiteDatabase } from 'expo-sqlite';

export type SqlBindValue = string | number | null | boolean | Uint8Array;
export type SqlBindParams = SqlBindValue[] | Record<string, SqlBindValue>;

export type SqlRunResult = {
  lastInsertRowId: number;
  changes: number;
};

/**
 * Thin query-executor adapter decoupling migrations, seeding, and repositories
 * from `expo-sqlite` so the same SQL layer can run against Node SQLite in tests.
 */
export interface DatabaseExecutor {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlBindParams): Promise<SqlRunResult>;
  getFirst<T>(sql: string, params?: SqlBindParams): Promise<T | null>;
  getAll<T>(sql: string, params?: SqlBindParams): Promise<T[]>;
  withTransaction<T>(task: (tx: DatabaseExecutor) => Promise<T>): Promise<T>;
}

/**
 * Adapts an `expo-sqlite` `SQLiteDatabase` instance to `DatabaseExecutor`.
 * Do not nest `withTransaction` calls on the same connection.
 */
export function createExpoSQLiteExecutor(db: SQLiteDatabase): DatabaseExecutor {
  const executor: DatabaseExecutor = {
    async exec(sql) {
      await db.execAsync(sql);
    },

    async run(sql, params) {
      const result =
        params === undefined
          ? await db.runAsync(sql)
          : await db.runAsync(sql, params);
      return {
        lastInsertRowId: result.lastInsertRowId,
        changes: result.changes,
      };
    },

    async getFirst<T>(sql: string, params?: SqlBindParams) {
      return params === undefined
        ? await db.getFirstAsync<T>(sql)
        : await db.getFirstAsync<T>(sql, params);
    },

    async getAll<T>(sql: string, params?: SqlBindParams) {
      return params === undefined
        ? await db.getAllAsync<T>(sql)
        : await db.getAllAsync<T>(sql, params);
    },

    async withTransaction<T>(task: (tx: DatabaseExecutor) => Promise<T>) {
      let value!: T;
      await db.withTransactionAsync(async () => {
        value = await task(executor);
      });
      return value;
    },
  };

  return executor;
}
