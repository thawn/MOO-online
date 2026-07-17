/**
 * Integration tests for diplomatic state persistence.
 *
 * Verifies the full lifecycle: combat → persist (war) → decay (alert) → peace.
 *
 * Diplomatic contact is established through:
 * - Combat (space or ground battles)
 * - Ship detection (enemy ships within detection/spotted range)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame, seedCloseStars } from './integrationFixtures.js';
import { ShipsRepo, ShipDesignsRepo } from './integrationFixtures.js';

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

function setupCombat(_app: Awaited<ReturnType<typeof buildApp>>) {
  return async () => {
    await currentPool.execute('UPDATE players SET surrender_chance = 1.0 WHERE id = 2');

    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const p1Destroyer = designs1.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P1Destroyer',
      owner_id: 1,
      design_id: p1Destroyer.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 60,
      max_hp: 60,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const p2Destroyer = designs2.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P2Destroyer',
      owner_id: 2,
      design_id: p2Destroyer.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 5,
      max_hp: 5,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
  };
}

function findDiplo(body: any, opponentId: number) {
  return (body.diplomaticStates || []).find((d: any) => d.opponentId === opponentId);
}

function getState(res: { body: string }) {
  const body = JSON.parse(res.body);
  const entry = findDiplo(body, 2);
  return entry?.state || 'no-opponent';
}

// ================================================================
// Diplomatic state persistence and state transitions
// ================================================================

describe('POST /api/next_turn diplomatic state persistence', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let setupCombatShips: () => Promise<void>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    setupCombatShips = setupCombat(app);
  });

  it('war state persists and decays to alert when stale > 0', async () => {
    await setupCombatShips();

    // Turn 1: combat → war
    let turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('war');

    // Turn 2: no combat → war decays to alert
    turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('alert');

    // Turns 3-10: no combat → still alert
    for (let i = 0; i < 8; i++) {
      turn = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(turn.statusCode).toBe(200);
      expect(getState(turn)).toBe('alert');
    }
  });

  it('alert transitions to peace when stale >= 10', async () => {
    await setupCombatShips();

    // Turn 1: combat → war
    let turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('war');

    // Turn 2: no combat → alert
    turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('alert');

    // Need 10 turns of no combat from alert → peace
    for (let i = 0; i < 10; i++) {
      turn = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(turn.statusCode).toBe(200);
    }

    // Stale should now be >= 10 → peace
    turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('peace');
  });

  it('war state resets stale when combat resumes after alert', async () => {
    await setupCombatShips();

    // Turn 1: combat → war
    let turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('war');

    // Turn 2: no combat → alert
    turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('alert');

    // Turn 3: more time passes → still alert
    turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('alert');

    // Add ships for combat again → war resets stale to 0
    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const p1Destroyer = designs1.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P1Destroyer2',
      owner_id: 1,
      design_id: p1Destroyer.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 60,
      max_hp: 60,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const p2Destroyer = designs2.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P2Destroyer2',
      owner_id: 2,
      design_id: p2Destroyer.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 5,
      max_hp: 5,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    // Combat → war again
    turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('war');

    // No combat → alert (stale was reset to 0)
    turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('alert');
  });

  it('combat on alternate turns keeps war state', async () => {
    await setupCombatShips();

    // Combat
    let turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(getState(turn)).toBe('war');

    // No combat → alert
    turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(getState(turn)).toBe('alert');

    // Add ships for combat again → war
    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const p1Destroyer = designs1.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P1Destroyer3',
      owner_id: 1,
      design_id: p1Destroyer.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 60,
      max_hp: 60,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const p2Destroyer = designs2.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P2Destroyer3',
      owner_id: 2,
      design_id: p2Destroyer.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 5,
      max_hp: 5,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    // Combat → war
    turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(getState(turn)).toBe('war');

    // No combat → alert
    turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(getState(turn)).toBe('alert');
  });
});

// ================================================================
// Detection-based diplomatic contact
// ================================================================

describe('Detection-based diplomatic contact', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedCloseStars();
  });

  it('detecting an enemy ship establishes diplomatic contact (peace)', async () => {
    // star2 is at (0.15, 0.1), star1 at (0.1, 0.1) — distance 0.05, exactly at detection range
    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const p2Scout = designs2.find((d) => d.name === 'Scout')!;

    // Place P2 scout at star1 — within P1's planet detection range
    await ShipsRepo.insert({
      name: 'P2Scout',
      owner_id: 2,
      design_id: p2Scout.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 30,
      max_hp: 30,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    // P1's game data should now show P2 as detected (detection doesn't need next_turn)
    let res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    let body = JSON.parse(res.body);
    expect(findDiplo(body, 2)?.state).toBe('peace');

    // After next_turn, contact persists (peace record created in DB)
    res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    body = JSON.parse(res.body);
    expect(findDiplo(body, 2)).toBeDefined();
  });

  it('detected opponent persists across subsequent turns via get_player_game_data', async () => {
    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const p2Scout = designs2.find((d) => d.name === 'Scout')!;

    await ShipsRepo.insert({
      name: 'P2Scout2',
      owner_id: 2,
      design_id: p2Scout.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 30,
      max_hp: 30,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    // Trigger detection via next_turn
    let res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(findDiplo(JSON.parse(res.body), 2)).toBeDefined();

    // Subsequent get_player_game_data should still show the opponent
    res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(findDiplo(JSON.parse(res.body), 2)).toBeDefined();
  });

  it('combat overrides detection-based peace', async () => {
    await setupCombat(app)();

    let res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(getState(res)).toBe('war');
  });
});

// ================================================================
// Per-side standing penalties — unarmed visitor destroyed
// ================================================================

describe('Armed vs unarmed standing penalty', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
  });

  async function getPlayerStanding(playerId: number, opponentId: number) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: playerId },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    return findDiplo(body, opponentId)?.standing ?? null;
  }

  it('unarmed ship destroyed by armed fleet: only loser penalized', async () => {
    await currentPool.execute('UPDATE players SET surrender_chance = 0.0 WHERE id = 2');

    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const p1Destroyer = designs1.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P1Destroyer',
      owner_id: 1,
      design_id: p1Destroyer.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 60,
      max_hp: 60,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    // P2 has an unarmed ship (Scout) at star 1
    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const p2Scout = designs2.find((d) => d.name === 'Scout')!;
    await ShipsRepo.insert({
      name: 'P2Scout',
      owner_id: 2,
      design_id: p2Scout.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 30,
      max_hp: 30,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    // P1 next_turn: combat resolved, diplomacy processed
    let res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    // Check both players' standing
    const p1StandingTowardP2 = await getPlayerStanding(1, 2);
    const p2StandingTowardP1 = await getPlayerStanding(2, 1);

    // P1 lost nothing → standing should be 0 (no penalty)
    expect(p1StandingTowardP2).toBe(0);

    // P2 lost a ship → standing should be negative (penalty applied)
    expect(p2StandingTowardP1).toBeLessThan(0);
  });

  it('unarmed ship surrenders to armed fleet: only loser penalized', async () => {
    await currentPool.execute('UPDATE players SET surrender_chance = 1.0 WHERE id = 2');

    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const p1Destroyer = designs1.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P1Destroyer',
      owner_id: 1,
      design_id: p1Destroyer.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 60,
      max_hp: 60,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const p2Scout = designs2.find((d) => d.name === 'Scout')!;
    await ShipsRepo.insert({
      name: 'P2Scout',
      owner_id: 2,
      design_id: p2Scout.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 30,
      max_hp: 30,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    let res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    const p1StandingTowardP2 = await getPlayerStanding(1, 2);
    const p2StandingTowardP1 = await getPlayerStanding(2, 1);

    // P1 lost nothing → standing should be 0
    expect(p1StandingTowardP2).toBe(0);

    // P2 lost a ship (via surrender/capture) → standing should be negative
    expect(p2StandingTowardP1).toBeLessThan(0);
  });
});
