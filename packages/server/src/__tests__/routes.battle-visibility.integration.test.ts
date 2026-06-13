/**
 * Integration tests for battle report visibility.
 *
 * Verifies that battle reports are only shown to players who were
 * involved (as attacker or defender), and that clearing battles for
 * one player does not remove reports for uninvolved players.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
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

const { StarsRepo }       = await import('../db/repositories/StarsRepo.js');
const { PlanetsRepo }     = await import('../db/repositories/PlanetsRepo.js');
const { PlayersRepo }     = await import('../db/repositories/PlayersRepo.js');
const { ShipsRepo }       = await import('../db/repositories/ShipsRepo.js');
const { ShipDesignsRepo } = await import('../db/repositories/ShipDesignsRepo.js');
const { BattleResultsRepo } = await import('../db/repositories/BattleResultsRepo.js');

const { newGalaxyRoute }   = await import('../routes/newGalaxy.js');
const { gameDataRoute }    = await import('../routes/gameData.js');
const { userInputRoute }   = await import('../routes/userInput.js');
const { nextTurnRoute }    = await import('../routes/nextTurn.js');
const { clearBattlesRoute } = await import('../routes/clearBattles.js');

async function buildApp() {
  const app = Fastify({ logger: false });
  await app.register(newGalaxyRoute);
  await app.register(gameDataRoute);
  await app.register(userInputRoute);
  await app.register(nextTurnRoute);
  await app.register(clearBattlesRoute);
  app.get('/api/health', async () => ({ status: 'ok' }));
  await app.ready();
  return app;
}

/** Place two enemy ships at the same star so combat fires on next_turn. */
async function seedCombatScenario(app: Awaited<ReturnType<typeof buildApp>>) {
  await PlayersRepo.createPlayers(3);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(3);

  const [star1, star2, star3] = await StarsRepo.insertMany([
    { type: 'yellow', name: 'Sol', x: 0.1, y: 0.1 },
    { type: 'yellow', name: 'Alpha Centauri', x: 0.9, y: 0.9 },
    { type: 'yellow', name: 'Vega', x: 0.5, y: 0.9 },
  ]);

  // Players 1 and 2 each own a planet; player 3 owns a separate planet
  await PlanetsRepo.insertMany([
    { star_id: star1.id, name: 'Earth',    environment: 'terran', size: 'medium', special: 'none', max_pop: 9.6, owner_id: 1, population: 2, industry: 50, troops: 0 },
    { star_id: star2.id, name: 'New Eden', environment: 'terran', size: 'medium', special: 'none', max_pop: 9.6, owner_id: 2, population: 2, industry: 50, troops: 0 },
    { star_id: star3.id, name: 'Vega II',  environment: 'terran', size: 'medium', special: 'none', max_pop: 9.6, owner_id: 3, population: 2, industry: 50, troops: 0 },
  ]);

  const design1 = await ShipDesignsRepo.create('P1 Fighter', 'tiny', ['weapon_laser'], 1);
  const design2 = await ShipDesignsRepo.create('P2 Fighter', 'tiny', ['weapon_laser'], 2);

  // Place both ships at star1 so they fight
  await ShipsRepo.insert({ name: 'P1 Ship', owner_id: 1, design_id: design1.id, location_type: 'star', location_id: star1.id, dest_star_id: null, transit_progress: 0, hp: 10, max_hp: 10, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null });
  await ShipsRepo.insert({ name: 'P2 Ship', owner_id: 2, design_id: design2.id, location_type: 'star', location_id: star1.id, dest_star_id: null, transit_progress: 0, hp: 10, max_hp: 10, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null });

  return { star1, star2, star3 };
}

describe('Battle visibility: only involved players see battle reports', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedCombatScenario(app);

    // Trigger combat by ending player 1's turn
    await app.inject({ method: 'POST', url: '/api/next_turn', payload: { currentPlayer: 1 } });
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
    await seedCombatScenario(app);
    await app.inject({ method: 'POST', url: '/api/next_turn', payload: { currentPlayer: 1 } });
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
