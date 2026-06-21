import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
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

const SCHEMA_HASH_KEY = 'schema_hash';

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
 * Compute a stable SHA-256 hash of the current schema.sql file.
 * Uses the raw file contents — translateSchema() is deterministic so the
 * same raw file always yields the same translated output.
 */
function computeSchemaHash(): string {
  const raw = readFileSync(SCHEMA_PATH, 'utf8');
  return createHash('sha256').update(raw).digest('hex');
}

/**
 * Look up the stored schema hash in game_config for both MySQL and SQLite.
 * Returns undefined if game_config doesn't exist or the row is absent
 * (i.e. a fresh database).
 */
async function getStoredSchemaHash(pool: SqlitePool | mysql.Pool): Promise<string | null> {
  try {
    if (config.dbDriver === 'mysql') {
      const [rows] = await (pool as mysql.Pool).query<RowDataPacket[]>(
        `SELECT value FROM game_config WHERE config_key = ?`,
        [SCHEMA_HASH_KEY],
      );
      return rows.length > 0 ? String(rows[0].value) : null;
    } else {
      const sqlitePool = pool as SqlitePool;
      const [rows] = await sqlitePool.execute<RowDataPacket[]>(
        `SELECT value FROM game_config WHERE config_key = ?`,
        [SCHEMA_HASH_KEY],
      );
      return rows.length > 0 ? String(rows[0].value) : null;
    }
  } catch {
    // game_config table doesn't exist yet (brand new DB) — treat as no hash stored
    return null;
  }
}

/**
 * Store the current schema hash in game_config so future restarts can
 * detect whether the schema has changed.
 */
async function storeSchemaHash(pool: SqlitePool | mysql.Pool, hash: string): Promise<void> {
  const hashStr = String(hash);
  if (config.dbDriver === 'mysql') {
    const mysqlPool = pool as mysql.Pool;
    const conn = await mysqlPool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(
        `INSERT INTO game_config (config_key, value) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE value = ?`,
        [SCHEMA_HASH_KEY, hashStr, hashStr],
      );
      await conn.commit();
    } catch {
      await conn.rollback();
      throw new Error(`Failed to store schema hash: ${hashStr}`);
    } finally {
      conn.release();
    }
  } else {
    const sqlitePool = pool as SqlitePool;
    // INSERT OR IGNORE + separate UPDATE is portable SQLite (no ON CONFLICT UPDATE in raw better-sqlite3 without RETURNING)
    await sqlitePool.execute(
      `INSERT OR IGNORE INTO game_config (config_key, value) VALUES (?, ?)`,
      [SCHEMA_HASH_KEY, hashStr],
    );
    await sqlitePool.execute(
      `UPDATE game_config SET value = ? WHERE config_key = ?`,
      [hashStr, SCHEMA_HASH_KEY],
    );
  }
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

/**
 * Ensure the database schema matches schema.sql.
 *
 * On startup this is called instead of the unconditional resetDb().
 * If the stored schema hash matches the current file, nothing happens
 * and all existing game data is preserved.  If the hash differs or is
 * absent (fresh database / schema change), a full reset is performed and
 * the new hash is recorded.
 *
 * Works for both MySQL and SQLite drivers.
 */
export async function ensureSchema(pool: SqlitePool | mysql.Pool): Promise<void> {
  const currentHash = computeSchemaHash();
  const storedHash = await getStoredSchemaHash(pool);

  if (storedHash === currentHash) {
    return;
  }

  await resetDb(pool);
  await storeSchemaHash(pool, currentHash);
}
