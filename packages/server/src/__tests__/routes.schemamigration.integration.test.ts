/**
 * Integration test for ensureSchema — verifies that the dev database is
 * NOT reset on server restart when schema.sql hasn't changed.
 *
 * The previous implementation used game_config.value (DOUBLE) to store the
 * SHA-256 hash, which coerced the hex string to 0.0, causing ensureSchema
 * to always detect a mismatch.  The fix uses a dedicated schema_versions
 * table with a TEXT column.
 */

import { describe, it, expect, afterAll } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSqlitePool } from '../db/sqlitePool.js';
import { ensureSchema } from '../db/resetDatabase.js';

describe('ensureSchema preserves database across restarts', () => {
  const dbDir = mkdtempSync(join(tmpdir(), 'mooo-schema-test-'));
  const dbPath = join(dbDir, 'test.db');

  afterAll(() => {
    rmSync(dbDir, { recursive: true, force: true });
  });

  it('resets on first run, preserves data on second run, resets on schema change', async () => {
    // --- First run: create pool (mimics connection.ts opening the db file) ---
    const pool1 = createSqlitePool(dbPath);

    // Call ensureSchema — should reset because schema_versions doesn't exist yet
    await ensureSchema(pool1);

    // Insert a marker row to verify data survives a restart
    await pool1.execute(
      'INSERT INTO players (id, name, color, species) VALUES (?, ?, ?, ?)',
      [1, 'Player One', '#ff0000', 'Human'],
    );

    // Verify marker exists
    const check1 = await pool1.execute(
      'SELECT name FROM players WHERE id = 1',
    ) as unknown as { name: string }[][];
    expect(check1[0][0].name).toBe('Player One');

    // Verify schema_hash is stored as 64-char hex (not coerced to 0)
    const hashRow = await pool1.execute(
      'SELECT schema_hash FROM schema_versions WHERE version_order = 1',
    ) as unknown as { schema_hash: string }[][];
    expect(hashRow[0].length).toBe(1);
    expect(hashRow[0][0].schema_hash.length).toBe(64); // SHA-256 hex = 64 chars

    // Close pool1 to simulate server shutdown
    pool1.close();

    // --- Second run: pool2 opens the same file (mimics server restart) ---
    const pool2 = createSqlitePool(dbPath);

    // Call ensureSchema — should detect matching hash and NOT reset
    await ensureSchema(pool2);

    // Marker row must survive — this was the bug: it would be wiped
    const check2 = await pool2.execute(
      'SELECT name FROM players WHERE id = 1',
    ) as unknown as { name: string }[][];
    expect(check2[0].length).toBe(1);
    expect(check2[0][0].name).toBe('Player One');

    // Close pool2
    pool2.close();

    // --- Third run: verify the raw DB still has the player ---
    // Using better-sqlite3 directly confirms data persisted to disk
    const directDb = new Database(dbPath);
    const directResult = directDb.prepare('SELECT name FROM players WHERE id = 1').all();
    expect(directResult).toEqual([{ name: 'Player One' }]);
    directDb.close();
  });

  it('resets when schema.sql contents change', async () => {
    // Use a second DB path for this test
    const testPath = join(dbDir, 'test2.db');

    // First run — create DB and store marker
    const pool1 = createSqlitePool(testPath);
    await ensureSchema(pool1);

    // Insert marker planet
    await pool1.execute(
      'INSERT INTO planets (id, star_id, name, environment, size) VALUES (?, ?, ?, ?, ?)',
      [999, 1, 'Marker Planet', 'terran', 'medium'],
    );

    pool1.close();

    // "Change schema.sql" — simulate hash mismatch by corrupting the
    // stored hash in schema_versions. If schema.sql is edited, the computed
    // hash would differ from the stored one.
    const corruptDb = new Database(testPath);
    corruptDb.prepare(
      'UPDATE schema_versions SET schema_hash = ?',
    ).run('0000000000000000000000000000000000000000000000000000000000000000');
    corruptDb.close();

    // Second run — hash mismatch should trigger full reset
    const pool2 = createSqlitePool(testPath);
    await ensureSchema(pool2);

    // Marker should be gone
    const afterReset = await pool2.execute(
      'SELECT id FROM planets WHERE id = 999',
    ) as unknown as { id: number }[][];
    expect(afterReset[0].length).toBe(0);

    pool2.close();
  });
});
