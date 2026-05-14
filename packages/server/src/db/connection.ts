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
