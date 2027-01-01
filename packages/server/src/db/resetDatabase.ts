import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import type mysql from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { splitSqlStatements, translateSchema } from '@mooo/shared/schema';
import { readSchemaSql } from './schema.js';
import type { SqlitePool } from './sqlitePool.js';
import { config } from '../config.js';

type TableNameRow = { name: string } & RowDataPacket;

const SCHEMA_STATE_ID = 1;

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String(err.code) : '';
  const message = 'message' in err ? String(err.message) : String(err);
  return (
    code === 'ER_NO_SUCH_TABLE' || /no such table/i.test(message) || /doesn't exist/i.test(message)
  );
}

/** Drop all tables and execute schema.sql seed statements against a MySQL pool. */
async function resetMysql(pool: mysql.Pool): Promise<void> {
  const [tables] = await pool.query<RowDataPacket[]>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = ?`,
    [config.db.database]
  );
  for (const { table_name } of tables) {
    await pool.query(`DROP TABLE IF EXISTS \`${table_name}\``);
  }

  for (const stmt of splitSqlStatements(readSchemaSql())) {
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

  for (const stmt of translateSchema(readSchemaSql())) {
    try {
      db.exec(stmt);
    } catch (err) {
      throw new Error(`SQLite schema error in statement:\n${stmt}\n\n${err}`);
    }
  }
}

/** Compute a stable SHA-256 hash of the current schema.sql file. */
export function computeSchemaHash(): string {
  return createHash('sha256').update(readSchemaSql()).digest('hex');
}

async function getStoredSchemaHash(pool: SqlitePool | mysql.Pool): Promise<string | null> {
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT schema_hash FROM schema_state WHERE id = ?',
      [SCHEMA_STATE_ID]
    );
    return Array.isArray(rows) && rows.length > 0 ? String(rows[0].schema_hash) : null;
  } catch (err) {
    if (isMissingTableError(err)) return null;
    throw err;
  }
}

async function storeSchemaHash(pool: SqlitePool | mysql.Pool, hash: string): Promise<void> {
  await pool.execute('DELETE FROM schema_state');
  await pool.execute('INSERT INTO schema_state (id, schema_hash) VALUES (?, ?)', [
    SCHEMA_STATE_ID,
    hash,
  ]);
}

/**
 * Drop all tables and recreate them from schema.sql, then record the schema hash.
 * Works for both MySQL and SQLite drivers.
 */
export async function resetDb(pool: SqlitePool | mysql.Pool): Promise<void> {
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
 * If the stored hash matches, existing data is preserved. Otherwise the database
 * is fully reset from schema.sql and the new hash is recorded. Returns whether a
 * reset occurred.
 */
export async function ensureSchema(pool: SqlitePool | mysql.Pool): Promise<boolean> {
  const currentHash = computeSchemaHash();
  const storedHash = await getStoredSchemaHash(pool);

  if (storedHash === currentHash) {
    console.log(`[ensureSchema] hash matches — skipping reset`);
    return false;
  }

  console.log(
    `[ensureSchema] hash mismatch: stored=${storedHash?.substring(0, 16)}..., current=${currentHash.substring(0, 16)}... — resetting database`
  );
  await resetDb(pool);
  console.log(`[ensureSchema] stored new hash (via resetDb)`);
  return true;
}
