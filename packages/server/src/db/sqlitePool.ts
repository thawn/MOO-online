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
 * init script) and translated to SQLite-compatible DDL at runtime.  There is
 * no separate SQLite schema to maintain.
 *
 * MySQL → SQLite translation applied:
 *  - DB management statements (DROP/CREATE DATABASE, CREATE USER, GRANT, USE)
 *    are stripped.
 *  - SQL comment lines (`--`) are stripped (prevents a leading comment from
 *    being treated as an empty statement after semicolon splitting).
 *  - `id INT NOT NULL AUTO_INCREMENT PRIMARY KEY` → `id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT`
 *    (SQLite requires the `INTEGER` keyword — not `INT` — for AUTOINCREMENT.)
 *  - `INSERT IGNORE INTO` → `INSERT OR IGNORE INTO` for idempotency
 *
 * SQL compatibility notes
 * -----------------------
 * All queries in the repositories are standard SQL except one:
 *   `PlanetsRepo.updateHomeworld` uses a MySQL multi-table `UPDATE … JOIN`.
 * That query is detected by pattern and rewritten as a sequence of plain
 * SQLite statements.  Everything else runs unchanged after stripping MySQL
 * backtick quoting.
 */

import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { QueryResult, FieldPacket } from 'mysql2/promise';

// ── Schema translation ────────────────────────────────────────────────────────

const SCHEMA_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../db/schema.sql',
);

/**
 * Translate MySQL DDL/DML to SQLite-compatible SQL.
 * Returns an array of individual SQL statements ready to execute.
 */
function translateSchema(mysql: string): string[] {
  const lines = mysql.split('\n');
  const out: string[] = [];

  for (const raw of lines) {
    let line = raw;

    // Strip MySQL-only DB management lines
    if (/^\s*(DROP\s+DATABASE|CREATE\s+DATABASE|CREATE\s+USER|GRANT\s+ALL|USE\s+\w)/i.test(line)) {
      continue;
    }

    // Strip SQL comment lines (so a leading comment doesn't swallow the next statement)
    if (/^\s*--/.test(line)) continue;

    // id INT NOT NULL AUTO_INCREMENT PRIMARY KEY → INTEGER PRIMARY KEY AUTOINCREMENT
    // SQLite requires INTEGER (not INT) for AUTOINCREMENT to be valid
    line = line.replace(
      /\bid\s+INT\s+NOT\s+NULL\s+AUTO_INCREMENT\s+PRIMARY\s+KEY/gi,
      'id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT',
    );

    // INSERT IGNORE INTO → INSERT OR IGNORE INTO (idempotent seed data)
    line = line.replace(/\bINSERT\s+IGNORE\s+INTO\b/gi, 'INSERT OR IGNORE INTO');

    out.push(line);
  }

  return out.join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// ── Type shims ───────────────────────────────────────────────────────────────

export interface SqliteResultSetHeader {
  insertId: number;
  affectedRows: number;
}

export type SqliteExecuteResult =
  | [Record<string, unknown>[], null]
  | [SqliteResultSetHeader, null];

export type SqlitePool = {
  execute<T extends QueryResult = QueryResult>(sql: string, params?: unknown[]): Promise<[T, FieldPacket[]]>;
  getConnection: () => Promise<{
    beginTransaction: () => Promise<void>;
    execute<T extends QueryResult = QueryResult>(sql: string, params?: unknown[]): Promise<[T, FieldPacket[]]>;
    commit: () => Promise<void>;
    rollback: () => Promise<void>;
    release: () => void;
  }>;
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
export function createSqlitePool(
  filePath: string = ':memory:',
  seed = true,
): SqlitePool {
  const db = new Database(filePath);

  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = OFF');

  const mysqlSql = readFileSync(SCHEMA_PATH, 'utf8');
  const statements = translateSchema(mysqlSql);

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
    // Strip MySQL backtick quoting — SQLite accepts bare identifiers
    const normalised = sql.replace(/`([^`]+)`/g, '$1');

    // Intercept the one MySQL-specific multi-table UPDATE … JOIN
    if (/UPDATE\s+planets\s+JOIN/i.test(normalised)) {
      return runUpdateHomeworld(params);
    }

    const stmt = db.prepare(normalised);
    if (stmt.reader) {
      return [stmt.all(...params) as Record<string, unknown>[], null];
    }
    const info = stmt.run(...params);
    return [
      { insertId: info.lastInsertRowid as number, affectedRows: info.changes },
      null,
    ];
  }

  /**
   * SQLite rewrite of PlanetsRepo.updateHomeworld's MySQL multi-table UPDATE.
   *
   * Original MySQL param order: [species, starId, homeworldName, playerId, planetId]
   */
  function runUpdateHomeworld(params: unknown[]): SqliteExecuteResult {
    const [species, starId, homeworldName, playerId, planetId] = params;

    const sp = db
      .prepare('SELECT * FROM species WHERE name LIKE ?')
      .get(species) as Record<string, unknown> | undefined;
    if (!sp) throw new Error(`Species '${species}' not found`);

    const sz = db
      .prepare('SELECT population FROM planet_sizes WHERE size LIKE ?')
      .get(sp['planet_size']) as { population: number } | undefined;
    if (!sz) throw new Error(`Planet size '${sp['planet_size']}' not found`);

    const env = db
      .prepare('SELECT population_factor FROM planet_environments WHERE environment = ?')
      .get('terran') as { population_factor: number } | undefined;
    if (!env) throw new Error(`planet_environments row for 'terran' not found`);

    const max_pop = sz.population * env.population_factor;

    const info = db.prepare(`
      UPDATE planets
      SET star_id   = ?,
          name      = ?,
          environment = ?,
          size      = ?,
          special   = ?,
          max_pop   = ?,
          owner_id  = ?,
          population = ?,
          industry  = ?
      WHERE id = ?
    `).run(
      starId, homeworldName,
      sp['optimal_env'], sp['planet_size'], sp['planet_special'],
      max_pop, playerId,
      sp['planet_start_pop'], sp['planet_start_industry'],
      planetId,
    );

    return [{ insertId: 0, affectedRows: info.changes }, null];
  }

  // ── Pool object ──────────────────────────────────────────────────────────

  return {
    _db: db,

    async execute<T extends QueryResult = QueryResult>(sql: string, params: unknown[] = []) {
      return runSql(sql, params) as unknown as [T, FieldPacket[]];
    },

    async getConnection() {
      return {
        async beginTransaction() {},
        async execute<T extends QueryResult = QueryResult>(sql: string, params: unknown[] = []) {
          return runSql(sql, params) as unknown as [T, FieldPacket[]];
        },
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };
}
