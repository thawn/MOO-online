import mysql from 'mysql2/promise';
import { config } from '../config.js';
import { createSqlitePool, type SqlitePool } from './sqlitePool.js';
import { getActiveTransactionConnection } from './transaction.js';
import type { QueryResult, FieldPacket } from 'mysql2/promise';

const rawPool: SqlitePool | mysql.Pool =
  config.dbDriver === 'sqlite'
    ? createSqlitePool(config.db.sqliteFile)
    : mysql.createPool({
        host: config.db.host,
        port: config.db.port,
        user: config.db.user,
        password: config.db.password,
        database: config.db.database,
        waitForConnections: true,
        connectionLimit: 10,
      });

/**
 * Shared database connection pool.
 *
 * When a transaction is active (via `withTransaction`), `execute` is routed
 * through the transaction connection so repository calls participate in the
 * transaction for both SQLite and MySQL.
 */
export const pool: SqlitePool | mysql.Pool = new Proxy(rawPool, {
  get(target, prop) {
    if (prop === 'execute') {
      return async (sql: string, params?: unknown[]) => {
        const conn = getActiveTransactionConnection();
        if (conn) {
          return conn.execute(sql, params);
        }
        return (
          target as { execute: (s: string, p?: unknown[]) => Promise<[QueryResult, FieldPacket[]]> }
        ).execute(sql, params);
      };
    }
    const value = Reflect.get(target, prop, target);
    return typeof value === 'function' ? value.bind(target) : value;
  },
}) as SqlitePool | mysql.Pool;

/**
 * Reset the auto-increment sequence for a table so that the next inserted row
 * gets id = 1. Works for both SQLite and MySQL.
 */
export async function resetAutoIncrement(tableName: string): Promise<void> {
  if (config.dbDriver === 'sqlite') {
    await pool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  } else {
    await pool.execute(`ALTER TABLE \`${tableName}\` AUTO_INCREMENT = 1`);
  }
}
