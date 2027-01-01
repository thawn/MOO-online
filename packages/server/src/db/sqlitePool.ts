/**
 * SQLite pool adapter for `@mooo/server`.
 *
 * Provides a `pool`-shaped object backed by `better-sqlite3` that implements
 * the same interface as the `mysql2/promise` pool used by the repositories.
 *
 * Supports two use-cases:
 *  - **Production / local dev:**  pass a file path → persistent `.db` file.
 *  - **Tests:**  pass `':memory:'` → in-memory database, no disk I/O.
 *
 * Schema source
 * -------------
 * The schema and seed data are read directly from `db/schema.sql` (the MySQL
 * init script) and translated to SQLite-compatible DDL at runtime by
 * {@link translateSchema}.  There is no separate SQLite schema to maintain.
 *
 * SQL compatibility notes
 * -----------------------
 * All queries in the repositories use standard SQL compatible with both SQLite
 * and MySQL.
 */

import Database from 'better-sqlite3';
import type { QueryResult, FieldPacket } from 'mysql2/promise';
import { translateSchema } from '@mooo/shared/schema';
import { readSchemaSql } from './schema.js';
import { getActiveTransactionConnection } from './transaction.js';

// ── Type shims ───────────────────────────────────────────────────────────────

export interface SqliteResultSetHeader {
  insertId: number;
  affectedRows: number;
}

export type SqliteExecuteResult = [Record<string, unknown>[], null] | [SqliteResultSetHeader, null];

export type SqlitePool = {
  execute<T extends QueryResult = QueryResult>(
    sql: string,
    params?: unknown[]
  ): Promise<[T, FieldPacket[]]>;
  getConnection: () => Promise<{
    beginTransaction: () => Promise<void>;
    execute<T extends QueryResult = QueryResult>(
      sql: string,
      params?: unknown[]
    ): Promise<[T, FieldPacket[]]>;
    commit: () => Promise<void>;
    rollback: () => Promise<void>;
    release: () => void;
  }>;
  /** Force WAL checkpoint — merges WAL into the main database file. */
  checkpoint: () => void;
  /** Close the underlying database connection and free native memory. */
  close: () => void;
  /** The underlying better-sqlite3 instance (useful in tests). */
  _db: Database.Database;
};

// ── Pool factory ─────────────────────────────────────────────────────────────

/**
 * Create a SQLite-backed pool shim.
 *
 * @param filePath  Path to the `.db` file, or `':memory:'` for an in-memory DB.
 * @param seed      When `true` (default) insert static seed data (species,
 *                  planet_sizes, environments, star_names, etc.) using
 *                  `INSERT OR IGNORE` so re-opening an existing file is safe.
 */
export function createSqlitePool(filePath: string = ':memory:', seed = true): SqlitePool {
  const db = new Database(filePath);

  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = OFF');

  const statements = translateSchema(readSchemaSql());

  // Split into DDL (CREATE TABLE) and DML (INSERT) so we can skip seed when !seed
  for (const stmt of statements) {
    if (!seed && /^\s*INSERT\s+OR\s+IGNORE/i.test(stmt)) continue;
    try {
      db.exec(stmt);
    } catch (err) {
      // Re-throw with context to aid debugging
      throw new Error(`SQLite schema error in statement:\n${stmt}\n\n${err}`);
    }
  }

  // ── SQL translation ──────────────────────────────────────────────────────

  function runSql(sql: string, params: unknown[] = []): SqliteExecuteResult {
    let normalised = sql.replace(/`([^`]+)`/g, '$1');
    normalised = normalised.replace(/\bINSERT\s+IGNORE\s+INTO\b/gi, 'INSERT OR IGNORE INTO');

    // Handle MySQL JSON_ARRAY_APPEND(col, '$', ?) since SQLite lacks this function.
    // We intercept it at the pool level and perform the append in Node.js.
    const jsonAppendMatch = sql.match(
      /(UPDATE)\s+(\w+)\s+SET\s+(\w+)\s*=\s*(JSON_ARRAY_APPEND\([^)]+\))\s+(WHERE\s+.*)/i
    );
    if (jsonAppendMatch) {
      const [, , tableName, colName, , whereClause] = jsonAppendMatch;
      const whereCount = (whereClause.match(/\?/g) || []).length;
      const appendValue = params[params.length - whereCount - 1];
      const whereParams = params.slice(params.length - whereCount);
      const selectResult = runSql(
        `SELECT ${colName} FROM ${tableName} ${whereClause}`,
        whereParams
      ) as unknown as [Record<string, string>[], null];
      const rows = selectResult[0];
      if (rows.length > 0) {
        const current = JSON.parse(rows[0][colName]);
        if (!current.includes(appendValue)) {
          current.push(appendValue);
        }
        runSql(`UPDATE ${tableName} SET ${colName} = ? ${whereClause}`, [
          JSON.stringify(current),
          ...whereParams,
        ]);
      }
      return [{ insertId: 0, affectedRows: rows.length }, null] as [SqliteResultSetHeader, null];
    }

    const stmt = db.prepare(normalised);
    if (stmt.reader) {
      return [stmt.all(...params) as Record<string, unknown>[], null];
    }
    const info = stmt.run(...params);
    return [{ insertId: info.lastInsertRowid as number, affectedRows: info.changes }, null];
  }

  // ── Concurrency control ──────────────────────────────────────────────────
  //
  // better-sqlite3 exposes one connection per pool. Serialize every direct
  // statement and every transaction behind a FIFO queue so concurrent HTTP
  // requests cannot interleave with, or execute inside, an in-flight
  // transaction. Calls made from inside the active transaction's async context
  // are routed through its connection and do not re-acquire the lock.

  let lockTail: Promise<void> = Promise.resolve();

  function acquireDbLock(): Promise<() => void> {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const wait = lockTail;
    lockTail = lockTail.then(() => hold);
    return wait.then(() => release);
  }

  // ── Pool object ──────────────────────────────────────────────────────────

  return {
    _db: db,

    checkpoint() {
      db.pragma('wal_checkpoint(PASSIVE)');
    },

    close() {
      db.close();
    },

    async execute<T extends QueryResult = QueryResult>(sql: string, params: unknown[] = []) {
      const active = getActiveTransactionConnection();
      if (active) {
        return active.execute<T>(sql, params);
      }
      const release = await acquireDbLock();
      try {
        return runSql(sql, params) as unknown as [T, FieldPacket[]];
      } finally {
        release();
      }
    },

    async getConnection() {
      let ownActive = false;
      let releaseLock: (() => void) | null = null;

      const releaseHeldLock = () => {
        releaseLock?.();
        releaseLock = null;
      };

      return {
        async beginTransaction() {
          if (ownActive) {
            throw new Error('SQLite transaction already active');
          }
          const release = await acquireDbLock();
          if (db.inTransaction) {
            release();
            throw new Error('SQLite transaction already active');
          }
          try {
            db.exec('BEGIN');
          } catch (err) {
            release();
            throw err;
          }
          ownActive = true;
          releaseLock = release;
        },
        async execute<T extends QueryResult = QueryResult>(sql: string, params: unknown[] = []) {
          return runSql(sql, params) as unknown as [T, FieldPacket[]];
        },
        async commit() {
          if (!ownActive) {
            throw new Error('No active SQLite transaction to commit');
          }
          db.exec('COMMIT');
          ownActive = false;
          releaseHeldLock();
        },
        async rollback() {
          if (!ownActive) {
            throw new Error('No active SQLite transaction to rollback');
          }
          db.exec('ROLLBACK');
          ownActive = false;
          releaseHeldLock();
        },
        release() {
          if (ownActive) {
            try {
              db.exec('ROLLBACK');
            } catch {
              // Ignore rollback failures on connection release.
            }
            ownActive = false;
            releaseHeldLock();
          }
        },
      };
    },
  };
}
