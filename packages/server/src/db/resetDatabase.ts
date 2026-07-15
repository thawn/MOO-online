import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type mysql from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import type { SqlitePool } from './sqlitePool.js';
import { translateSchema } from './translateSchema.js';
import { config } from '../config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = resolve(__dirname, '../../db/schema.sql');

const SCHEMA_VERSION_ORDER = 1;

/**
 * Count of how many times resetDb has been invoked since the counter was last
 * reset.  Exposed solely for tests to assert that unnecessary resets do not
 * occur.  Mutation is via `{ count }` object so it works across ESM import
 * boundaries (which make bare `let` bindings read-only via namespace import).
 */
export const resetDbCount = { count: 0 };

type TableNameRow = { name: string } & RowDataPacket;

/** Drop all tables and execute schema.sql seed statements against a MySQL pool. */
async function resetMysql(pool: mysql.Pool): Promise<void> {
  const [tables] = await pool.query<RowDataPacket[]>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = ?`,
    [config.db.database]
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
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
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
      if (/^\s*(DROP\s+DATABASE|CREATE\s+DATABASE|CREATE\s+USER|GRANT\s+ALL|USE\s+\w)/i.test(line))
        return false;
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
export function computeSchemaHash(): string {
  const raw = readFileSync(SCHEMA_PATH, 'utf8');
  return createHash('sha256').update(raw).digest('hex');
}

/**
 * Look up the stored schema hash in schema_versions for both MySQL and SQLite.
 * Returns null if the table doesn't exist or the row is absent
 * (i.e. a fresh database).
 */
async function getStoredSchemaHash(pool: SqlitePool | mysql.Pool): Promise<string | null> {
  try {
    if (config.dbDriver === 'mysql') {
      const [rows] = await (pool as mysql.Pool).query<RowDataPacket[]>(
        `SELECT schema_hash FROM schema_versions WHERE version_order = ?`,
        [SCHEMA_VERSION_ORDER]
      );
      return rows.length > 0 ? String(rows[0].schema_hash) : null;
    } else {
      const sqlitePool = pool as SqlitePool;
      const [rows] = await sqlitePool.execute<RowDataPacket[]>(
        `SELECT schema_hash FROM schema_versions WHERE version_order = ?`,
        [SCHEMA_VERSION_ORDER]
      );
      return rows.length > 0 ? String(rows[0].schema_hash) : null;
    }
  } catch {
    // schema_versions table doesn't exist yet (brand new DB) — treat as no hash stored
    return null;
  }
}

/**
 * Store the current schema hash in schema_versions so future restarts can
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
        `INSERT INTO schema_versions (version_order, schema_hash) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE schema_hash = ?`,
        [SCHEMA_VERSION_ORDER, hashStr, hashStr]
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
      `INSERT OR IGNORE INTO schema_versions (version_order, schema_hash) VALUES (?, ?)`,
      [SCHEMA_VERSION_ORDER, hashStr]
    );
    await sqlitePool.execute(`UPDATE schema_versions SET schema_hash = ? WHERE version_order = ?`, [
      hashStr,
      SCHEMA_VERSION_ORDER,
    ]);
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
  resetDbCount.count++;
  if (config.dbDriver === 'mysql') {
    await resetMysql(pool as mysql.Pool);
  } else {
    await resetSqlite(pool as SqlitePool);
  }
  await storeSchemaHash(pool, computeSchemaHash());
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

  if (storedHash !== currentHash) {
    console.log(
      `[ensureSchema] hash mismatch: stored=${storedHash?.substring(0, 16)}..., current=${currentHash?.substring(0, 16)}... — resetting database`
    );
  } else {
    console.log(`[ensureSchema] hash matches — skipping reset`);
    return;
  }

  await resetDb(pool);
  console.log(`[ensureSchema] stored new hash (via resetDb)`);
}
