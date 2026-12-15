/**
 * Integration tests for schema migration — verifies that the dev database is
 * NOT reset on server restart when schema.sql hasn't changed, and that
 * resetDb always preserves the schema_versions hash so subsequent restarts
 * don't trigger an unnecessary reset.
 */

import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSqlitePool } from '../db/sqlitePool.js';
import * as resetDbModule from '../db/resetDatabase.js';

const { ensureSchema, resetDb, computeSchemaHash, resetDbCount } = resetDbModule;

describe('ensureSchema preserves database across restarts', () => {
  const dbDir = mkdtempSync(join(tmpdir(), 'mooo-schema-test-'));

  afterAll(() => {
    rmSync(dbDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    // Reset call counter between test cases so each test starts from 0.
    resetDbCount.count = 0;
  });

  it('ensures hash is stored on first run and skips reset on restart', async () => {
    const dbPath = join(dbDir, 'test-first.db');

    // --- First run ---
    const pool1 = createSqlitePool(dbPath);
    await ensureSchema(pool1);

    // First run must have called resetDb once (no prior hash).
    expect(resetDbCount.count).toBe(1);

    // Insert a marker to verify data survives restart
    await pool1.execute('INSERT INTO players (id, name, color, species) VALUES (?, ?, ?, ?)', [
      1,
      'Player One',
      '#ff0000',
      'Human',
    ]);

    const beforeRestart = (await pool1.execute(
      'SELECT name FROM players WHERE id = 1'
    )) as unknown as { name: string }[][];
    expect(beforeRestart[0][0].name).toBe('Player One');

    // Verify schema_hash stored as 64-char hex.
    const hashRow = (await pool1.execute(
      'SELECT schema_hash FROM schema_versions WHERE version_order = 1'
    )) as unknown as { schema_hash: string }[][];
    expect(hashRow[0].length).toBe(1);
    expect(hashRow[0][0].schema_hash.length).toBe(64);

    pool1.close();

    // --- Second run (restart) ---
    resetDbCount.count = 0;
    const pool2 = createSqlitePool(dbPath);
    await ensureSchema(pool2);

    // Must NOT have called resetDb — hash matched.
    expect(resetDbCount.count).toBe(0);

    // Marker row must survive (proves DB was never reset).
    const afterRestart = (await pool2.execute(
      'SELECT name FROM players WHERE id = 1'
    )) as unknown as { name: string }[][];
    expect(afterRestart[0].length).toBe(1);
    expect(afterRestart[0][0].name).toBe('Player One');

    pool2.close();
  });

  it('resets when schema hash changes', async () => {
    const dbPath = join(dbDir, 'test-change.db');

    // First run — create DB and store marker.
    const pool1 = createSqlitePool(dbPath);
    await ensureSchema(pool1);

    await pool1.execute(
      'INSERT INTO planets (id, star_id, name, environment, size) VALUES (?, ?, ?, ?, ?)',
      [999, 1, 'Marker Planet', 'terran', 'medium']
    );

    pool1.close();

    // Simulate schema.sql change by corrupting the stored hash.
    const corruptDb = new Database(dbPath);
    corruptDb
      .prepare('UPDATE schema_versions SET schema_hash = ?')
      .run('0000000000000000000000000000000000000000000000000000000000000000');
    corruptDb.close();

    // Second run — hash mismatch should trigger reset.
    resetDbCount.count = 0;
    const pool2 = createSqlitePool(dbPath);
    await ensureSchema(pool2);

    expect(resetDbCount.count).toBe(1);

    // Marker should be gone.
    const afterReset = (await pool2.execute(
      'SELECT id FROM planets WHERE id = 999'
    )) as unknown as { id: number }[][];
    expect(afterReset[0].length).toBe(0);

    pool2.close();
  });

  it('resetDb always stores schema hash', async () => {
    const dbPath = join(dbDir, 'test-reset-hash.db');

    // Create fresh DB and store a known hash.
    const pool = createSqlitePool(dbPath);
    await ensureSchema(pool);

    const expectedHash = computeSchemaHash();

    // Directly query the hash — should match.
    const hashCheck = (await pool.execute(
      'SELECT schema_hash FROM schema_versions WHERE version_order = 1'
    )) as unknown as { schema_hash: string }[][];
    expect(hashCheck[0][0].schema_hash).toBe(expectedHash);

    pool.close();

    // Reopen and call resetDb (simulates /api/new_galaxy behaviour).
    const pool2 = createSqlitePool(dbPath);
    await resetDb(pool2);

    // Hash must still be stored after resetDb.
    const hashAfterReset = (await pool2.execute(
      'SELECT schema_hash FROM schema_versions WHERE version_order = 1'
    )) as unknown as { schema_hash: string }[][];
    expect(hashAfterReset[0][0].schema_hash).toBe(expectedHash);

    pool2.close();
  });

  it('new_galaxy-like flow does not cause unnecessary reset on restart', async () => {
    const dbPath = join(dbDir, 'test-new-galaxy.db');

    // Startup: ensureSchema initializes the DB.
    const pool1 = createSqlitePool(dbPath);
    await ensureSchema(pool1);
    pool1.close();

    // Simulate /api/new_galaxy calling resetDb.
    const pool2 = createSqlitePool(dbPath);
    await resetDb(pool2);

    // Insert gameplay data after the new galaxy.
    await pool2.execute('INSERT INTO players (id, name, color, species) VALUES (?, ?, ?, ?)', [
      1,
      'TestPlayer',
      '#00ff00',
      'Elk',
    ]);
    pool2.close();

    // Server restart: ensureSchema must NOT reset.
    resetDbCount.count = 0;
    const pool3 = createSqlitePool(dbPath);
    await ensureSchema(pool3);

    expect(resetDbCount.count).toBe(0);

    // Gameplay data must survive.
    const playerCheck = (await pool3.execute(
      'SELECT name FROM players WHERE id = 1'
    )) as unknown as { name: string }[][];
    expect(playerCheck[0][0].name).toBe('TestPlayer');

    pool3.close();
  });
});
