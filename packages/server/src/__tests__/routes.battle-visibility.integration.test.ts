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
  get pool() { return currentPool; },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(
      `DELETE FROM sqlite_sequence WHERE name = '${tableName}'`,
    );
  },
}));

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

import {
  buildApp,
  seedCombatScenario,
  ShipsRepo,
} from './integrationFixtures.js';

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
  });

  it('player 1 (attacker) sees the battle report', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/get_player_game_data', payload: { currentPlayer: 1 } });
    expect(res.statusCode).toBe(200);
    const battles = res.json().battles as unknown[];
    expect(battles.length).toBeGreaterThan(0);
  });

  it('player 2 (defender) sees the battle report', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/get_player_game_data', payload: { currentPlayer: 2 } });
    expect(res.statusCode).toBe(200);
    const battles = res.json().battles as unknown[];
    expect(battles.length).toBeGreaterThan(0);
  });

  it('player 3 (not involved) does NOT see the battle report', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/get_player_game_data', payload: { currentPlayer: 3 } });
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
  });

  it('player 1 clearing battles does not remove them for player 2', async () => {
    // Verify both see the battle
    const before1 = (await app.inject({ method: 'POST', url: '/api/get_player_game_data', payload: { currentPlayer: 1 } })).json().battles as unknown[];
    const before2 = (await app.inject({ method: 'POST', url: '/api/get_player_game_data', payload: { currentPlayer: 2 } })).json().battles as unknown[];
    expect(before1.length).toBeGreaterThan(0);
    expect(before2.length).toBeGreaterThan(0);

    // Player 1 clears their battles
    await app.inject({ method: 'POST', url: '/api/clear_battles', payload: { currentPlayer: 1 } });

    // Player 1 no longer sees battle
    const after1 = (await app.inject({ method: 'POST', url: '/api/get_player_game_data', payload: { currentPlayer: 1 } })).json().battles as unknown[];
    expect(after1.length).toBe(0);

    // Player 2 still sees the battle
    const after2 = (await app.inject({ method: 'POST', url: '/api/get_player_game_data', payload: { currentPlayer: 2 } })).json().battles as unknown[];
    expect(after2.length).toBeGreaterThan(0);
  });
});
