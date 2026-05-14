import mysql from 'mysql2/promise';
import { config } from '../config.js';
import { createSqlitePool, type SqlitePool } from './sqlitePool.js';

/**
 * Shared database connection pool.
 *
 * Exports a `pool` object with the same interface as `mysql2/promise` pool.
 * When `DB_DRIVER=sqlite` the pool is backed by `better-sqlite3` via
 * `sqlitePool.ts`; otherwise a standard MySQL pool is created.
 */
export const pool: SqlitePool | mysql.Pool =
  config.dbDriver === 'sqlite'
    ? createSqlitePool(config.db.sqliteFile)
    : mysql.createPool({
        host:     config.db.host,
        port:     config.db.port,
        user:     config.db.user,
        password: config.db.password,
        database: config.db.database,
        waitForConnections: true,
        connectionLimit: 10,
      });

/**
 * Reset the auto-increment sequence for a table so that the next inserted row
 * gets id = 1.  Works for both SQLite and MySQL.
 */
export async function resetAutoIncrement(tableName: string): Promise<void> {
  if (config.dbDriver === 'sqlite') {
    await pool.execute(
      `DELETE FROM sqlite_sequence WHERE name = '${tableName}'`,
    );
  } else {
    await pool.execute(`ALTER TABLE \`${tableName}\` AUTO_INCREMENT = 1`);
  }
}
