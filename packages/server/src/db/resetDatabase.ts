import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type mysql from 'mysql2/promise';
import type { QueryResult, RowDataPacket } from 'mysql2/promise';
import type { SqlitePool } from './sqlitePool.js';
import { translateSchema } from './translateSchema.js';
import { config } from '../config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = resolve(__dirname, '../../db/schema.sql');

type TableNameRow = { name: string } & RowDataPacket;

/** Drop all tables and execute schema.sql seed statements against a MySQL pool. */
async function resetMysql(pool: mysql.Pool): Promise<void> {
  const [tables] = await pool.query<RowDataPacket[]>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = ?`,
    [config.db.database],
  );
  for (const { table_name } of tables) {
    await pool.query(`DROP TABLE IF EXISTS \`${table_name}\``);
  }

  const schemaSql = readFileSync(SCHEMA_PATH, 'utf8');
  const statements = splitStatements(schemaSql);
  for (const stmt of statements) {
    try {
      await pool.query(stmt);
    } catch (err) {
      throw new Error(`MySQL schema error in statement:\n${stmt}\n\n${err}`);
    }
  }
}

/** Drop all tables and execute schema.sql (translated) against a SQLite pool. */
async function resetSqlite(pool: SqlitePool): Promise<void> {
  const db: Database.Database = pool._db;

  const [tables] = await pool.execute<TableNameRow[]>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  );
  for (const { name } of tables) {
    await pool.execute(`DROP TABLE IF EXISTS \`${name}\``);
  }

  const schemaSql = readFileSync(SCHEMA_PATH, 'utf8');
  const statements = translateSchema(schemaSql);
  for (const stmt of statements) {
    try {
      db.exec(stmt);
    } catch (err) {
      throw new Error(`SQLite schema error in statement:\n${stmt}\n\n${err}`);
    }
  }
}

/**
 * Split raw MySQL SQL into individual statements (semicolons).
 * Strips DB management lines (DROP/CREATE DATABASE, CREATE USER, GRANT, USE)
 * and SQL comments, like translateSchema does for SQLite.
 */
function splitStatements(mysqlSql: string): string[] {
  return mysqlSql
    .split('\n')
    .filter((line) => {
      if (/^\s*--/.test(line)) return false;
      if (/^\s*(DROP\s+DATABASE|CREATE\s+DATABASE|CREATE\s+USER|GRANT\s+ALL|USE\s+\w)/i.test(line)) return false;
      return true;
    })
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Drop all tables and recreate them from schema.sql.
 *
 * Designed to be called when starting a new galaxy to get a completely
 * clean slate. Also works for tests that use an in-memory database.
 * Works for both MySQL and SQLite drivers.
 */
export async function resetDb(pool: SqlitePool | mysql.Pool): Promise<void> {
  if (config.dbDriver === 'mysql') {
    await resetMysql(pool as mysql.Pool);
  } else {
    await resetSqlite(pool as SqlitePool);
  }
}
