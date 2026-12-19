/**
 * Integration tests for battle report visibility.
 *
 * Verifies that battle reports are only shown to players who were
 * involved (as attacker or defender), and that clearing battles for
 * one player does not remove reports for uninvolved players.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';

// ----------------------------------------------------------------
// Shared mutable pool — reassigned in beforeEach
// ----------------------------------------------------------------
let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

import { buildApp, seedCombatScenario, seedAiVsAiBattle } from './integrationFixtures.js';

describe('Battle visibility: only involved players see battle reports', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedCombatScenario();

    // Trigger combat by ending player 1's turn
    await app.inject({ method: 'POST', url: '/api/next_turn', payload: { currentPlayer: 1 } });
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('player 1 (attacker) sees the battle report', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const battles = res.json().battles as unknown[];
    expect(battles.length).toBeGreaterThan(0);
  });

  it('player 2 (defender) sees the battle report', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 2 },
    });
    expect(res.statusCode).toBe(200);
    const battles = res.json().battles as unknown[];
    expect(battles.length).toBeGreaterThan(0);
  });

  it('player 3 (not involved) does NOT see the battle report', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 3 },
    });
    expect(res.statusCode).toBe(200);
    const battles = res.json().battles as unknown[];
    expect(battles.length).toBe(0);
  });
});

describe('Battle visibility: clearing battles only affects the clearing player', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedCombatScenario();
    await app.inject({ method: 'POST', url: '/api/next_turn', payload: { currentPlayer: 1 } });
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('player 1 clearing battles does not remove them for player 2', async () => {
    // Verify both see the battle
    const before1 = (
      await app.inject({
        method: 'POST',
        url: '/api/get_player_game_data',
        payload: { currentPlayer: 1 },
      })
    ).json().battles as unknown[];
    const before2 = (
      await app.inject({
        method: 'POST',
        url: '/api/get_player_game_data',
        payload: { currentPlayer: 2 },
      })
    ).json().battles as unknown[];
    expect(before1.length).toBeGreaterThan(0);
    expect(before2.length).toBeGreaterThan(0);

    // Player 1 clears their battles
    await app.inject({ method: 'POST', url: '/api/clear_battles', payload: { currentPlayer: 1 } });

    // Player 1 no longer sees battle
    const after1 = (
      await app.inject({
        method: 'POST',
        url: '/api/get_player_game_data',
        payload: { currentPlayer: 1 },
      })
    ).json().battles as unknown[];
    expect(after1.length).toBe(0);

    // Player 2 still sees the battle
    const after2 = (
      await app.inject({
        method: 'POST',
        url: '/api/get_player_game_data',
        payload: { currentPlayer: 2 },
      })
    ).json().battles as unknown[];
    expect(after2.length).toBeGreaterThan(0);
  });
});

describe('AI-vs-AI battle visibility', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedAiVsAiBattle();
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('P1 (current player) receives only observed battle entries, no raw duplicates', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    const battles = body.battles as unknown[];

    // P2 vs P3 battle should appear exactly once for P1 (as observed)
    const aiVsAi = battles.filter((b: any) => b.attackerOwnerId !== 1 && b.defenderOwnerId !== 1);
    expect(aiVsAi.length).toBe(1);

    // The single entry should be the observed variant with a valid dbRowId
    const entry = aiVsAi[0] as any;
    expect(entry.observed).toBe(true);
    expect(entry.dbRowId).toBeDefined();
    expect(typeof entry.dbRowId).toBe('number');
    expect(entry.dbRowId).toBeGreaterThan(0);

    // No raw (non-observed) AI-vs-AI entries should leak through
    const rawEntries = battles.filter(
      (b: any) => b.attackerOwnerId !== 1 && b.defenderOwnerId !== 1 && !b.observed
    );
    expect(rawEntries.length).toBe(0);
  });

  it('observed battle persists in DB and is returned by get_player_game_data', async () => {
    const turnRes = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turnRes.statusCode).toBe(200);
    const turnBattles = turnRes.json().battles as unknown[];
    expect(turnBattles.filter((b: any) => b.observed).length).toBe(1);

    // Now fetch via get_player_game_data — should return the same battle
    const dataRes = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(dataRes.statusCode).toBe(200);
    const dataBattles = dataRes.json().battles as unknown[];
    const aiVsAi = dataBattles.filter(
      (b: any) => b.attackerOwnerId !== 1 && b.defenderOwnerId !== 1
    );
    expect(aiVsAi.length).toBe(1);
    expect((aiVsAi[0] as any).dbRowId).toBeDefined();
    expect((aiVsAi[0] as any).observed).toBe(true);
    expect((aiVsAi[0] as any).partialObservation).toBeTypeOf('boolean');
  });
});
