import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { QueryResult, RowDataPacket } from 'mysql2/promise';
import type { SqlitePool } from './sqlitePool.js';
import { translateSchema } from './translateSchema.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = resolve(__dirname, '../../db/schema.sql');

type TableNameRow = { name: string } & RowDataPacket;

/**
 * Drop all tables and recreate them from schema.sql.
 *
 * Designed to be called when starting a new galaxy to get a completely
 * clean slate. Also works for tests that use an in-memory database.
 */
export async function resetDb(pool: SqlitePool): Promise<void> {
  const db: Database.Database = pool._db;

  // Drop all tables in the current database.
  const [tables] = await pool.execute<TableNameRow[]>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  );
  for (const { name } of tables) {
    await pool.execute(`DROP TABLE IF EXISTS \`${name}\``);
  }

  // Recreate schema + seed data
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
