/**
 * Regression tests for BattleResultsRepo persistence of large battle reports.
 *
 * Large-fleet battles produce JSON blobs well above MySQL's 64 KB TEXT limit;
 * the schema must use LONGTEXT so inserts succeed on MySQL as well as SQLite.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readSchemaSql } from '@mooo/shared/schema';
import { createTestDb } from './testDb.js';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

import { BattleResultsRepo } from './integrationFixtures.js';

describe('BattleResultsRepo large payloads', () => {
  beforeEach(() => {
    currentPool = createTestDb();
  });

  afterEach(() => {
    currentPool.close();
  });

  it('declares json_blob as LONGTEXT in schema.sql', () => {
    const schema = readSchemaSql();
    expect(schema).toMatch(/json_blob\s+LONGTEXT\s+NOT\s+NULL/i);
  });

  it('round-trips a battle report larger than 64 KB', async () => {
    const ships = Array.from({ length: 2000 }, (_, i) => ({
      shipId: i,
      shipName: `Colony Ship ${i}`,
    }));
    const payload = JSON.stringify({ rounds: [{ round: 1, attackerShipsDestroyed: ships }] });
    expect(payload.length).toBeGreaterThan(64 * 1024);

    const id = await BattleResultsRepo.insert(1, 1, payload);
    const rows = await BattleResultsRepo.getForPlayer(1);
    const row = rows.find((r) => r.id === id);
    expect(row?.json_blob).toBe(payload);
  });
});
