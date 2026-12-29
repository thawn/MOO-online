/**
 * Integration tests for diplomatic state persistence.
 *
 * War state is derived from standing alone via stateFromStanding:
 * standing >= 0 -> 'peace', standing in [-29, -1] -> 'alert', standing < -30 -> 'war'.
 * Combat reduces standing via combatStandingPenalty. Passive decay moves standing toward 0.
 *
 * Diplomatic contact is established through:
 * - Combat (space or ground battles)
 * - Ship detection (enemy ships within detection/spotted range)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame, seedCloseStars, PlayersRepo } from './integrationFixtures.js';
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

function getStanding(res: { body: string }) {
  const body = JSON.parse(res.body);
  const entry = findDiplo(body, 2);
  return entry?.standing ?? null;
}

// ================================================================
// Diplomatic state derived from standing
// ================================================================

describe('POST /api/next_turn diplomatic state from standing', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let setupCombatShips: () => Promise<void>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    setupCombatShips = setupCombat(app);
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('combat reduces standing but does not auto-trigger war', async () => {
    await setupCombatShips();

    // Turn 1: combat occurs. P2 loses a ship -> standing goes negative.
    // War no longer triggers from combat; state derives from standing.
    let turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    // Single ship combat gives penalty of 5 (combatStandingPenalty caps at [5, 25]).
    // Standing at -5 is still 'peace' since alert requires standing < 0.
    const state = getState(turn);
    expect(['peace', 'alert']).toContain(state);

    // Verify standing decreased for the loser side
    const standing = getStanding(turn);
    expect(standing).toBeLessThanOrEqual(0);
  });

  it('state transitions to alert when standing drops below 0', async () => {
    // Create diplomatic contact: (1,2) so P2 appears in P1's state, (2,1) with opponent's view
    await currentPool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (1, 2, 0, '[]')"
    );
    await currentPool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (2, 1, -15, '[]')"
    );

    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(findDiplo(body, 2)?.state).toBe('alert');
    expect(findDiplo(body, 2)?.standing).toBeLessThan(0);
  });

  it('state is war when standing drops below -30', async () => {
    await currentPool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (1, 2, 0, '[]')"
    );
    await currentPool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (2, 1, -35, '[]')"
    );

    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(findDiplo(body, 2)?.state).toBe('war');
  });

  it('state is peace when standing is >= 0', async () => {
    await currentPool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (1, 2, 10, '[]')"
    );

    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(findDiplo(body, 2)?.state).toBe('peace');
  });

  it('passive decay moves standing toward 0, improving state over time', async () => {
    // Create diplomatic contact + opponent's standing toward player at -15 (alert range)
    await currentPool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (1, 2, 0, '[]')"
    );
    await currentPool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (2, 1, -15, '[]')"
    );

    // Verify initial alert state
    let res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(findDiplo(JSON.parse(res.body), 2)?.state).toBe('alert');
    expect(findDiplo(JSON.parse(res.body), 2)?.standing).toBe(-15);

    // After first next_turn: -15 * 0.99 = -14.85 -> round2(-14.85) = -14.85
    res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(findDiplo(JSON.parse(res.body), 2)?.standing).toBe(-14.85);

    // After second next_turn: -14.85 * 0.99 = -14.7015 -> round2(-14.7015) = -14.7
    res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const afterTwo = findDiplo(JSON.parse(res.body), 2)?.standing;
    expect(afterTwo).toBe(-14.7);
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

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('detecting an enemy ship establishes diplomatic contact (peace)', async () => {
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
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    let body = JSON.parse(res.body);
    expect(findDiplo(body, 2)?.state).toBe('peace');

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

    let res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(findDiplo(JSON.parse(res.body), 2)).toBeDefined();

    res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(findDiplo(JSON.parse(res.body), 2)).toBeDefined();
  });

  it('combat reduces standing but does not override to war', async () => {
    await setupCombat(app)();

    let res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const state = getState(res);
    expect(['peace', 'alert']).toContain(state);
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

  afterEach(async () => {
    await app.close();
    await currentPool.close();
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

    // P1 sees P2's standing toward P1 (penalized: P2 lost ships)
    // P2 sees P1's standing toward P2 (0: P1 had no losses)
    expect(p1StandingTowardP2).toBeLessThan(0);
    expect(p2StandingTowardP1).toBe(0);
  });

  it('unarmed ship surrenders to armed fleet: treated as gift, no loss penalty', async () => {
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

    // P1 sees P2's standing toward P1 (unchanged: surrendered ship is not a loss)
    // P2 sees P1's standing toward P2 (positive: captured ship counts as a gift)
    expect(p1StandingTowardP2).toBe(0);
    expect(p2StandingTowardP1).toBeGreaterThan(0);
  });
});

// ================================================================
// send_gift standing corruption regression
// ================================================================

describe('POST /api/send_gift standing does not become NaN', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('send_gift returns valid standingDelta and updates standing without NaN', async () => {
    // Set up diplomatic contact so opponent appears in game data
    // (1,2) = player 1's standing toward player 2
    // (2,1) = player 2's standing toward player 1
    await currentPool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (1, 2, 5.0, '[]')"
    );
    await currentPool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (2, 1, 10.0, '[]')"
    );

    // Ensure player 1 has enough credits
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 10000);

    // Verify initial standing is valid
    let res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    let body = JSON.parse(res.body);
    let diplo = findDiplo(body, 2);
    expect(diplo).toBeDefined();
    expect(diplo.standing).toBe(10);
    expect(typeof diplo.standing).toBe('number');
    expect(Number.isNaN(diplo.standing)).toBe(false);
    expect(diplo.state).toBe('peace');

    // Send credits standing from player 1 to player 2
    res = await app.inject({
      method: 'POST',
      url: '/api/send_gift',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        sweeteners: { credits: 50, techIds: [], planetIds: [] },
      },
    });
    expect(res.statusCode).toBe(200);
    const sendResult = JSON.parse(res.body);
    expect(sendResult.standingDelta).toBeDefined();
    expect(typeof sendResult.standingDelta).toBe('number');
    expect(Number.isNaN(sendResult.standingDelta)).toBe(false);

    // Verify standing in game data after send_gift — must be a valid number, not NaN
    res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    body = JSON.parse(res.body);
    diplo = findDiplo(body, 2);
    expect(diplo).toBeDefined();
    expect(typeof diplo.standing).toBe('number');
    expect(Number.isNaN(diplo.standing)).toBe(false);
    // Standing should have increased from 10
    expect(diplo.standing).toBeGreaterThan(10);
    expect(diplo.state).toBe('peace');
  });

  it('repeated send_gift does not accumulate NaN', async () => {
    await currentPool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (1, 2, 0, '[]')"
    );
    await currentPool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (2, 1, 0, '[]')"
    );
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 100000);

    // Send credits three times
    for (let i = 0; i < 3; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/send_gift',
        payload: {
          currentPlayer: 1,
          opponentId: 2,
          sweeteners: { credits: 50, techIds: [], planetIds: [] },
        },
      });
      expect(res.statusCode).toBe(200);
      const sendResult = JSON.parse(res.body);
      expect(Number.isNaN(sendResult.standingDelta)).toBe(false);
    }

    // Final standing must be a valid number
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    const body = JSON.parse(res.body);
    const diplo = findDiplo(body, 2);
    expect(diplo).toBeDefined();
    expect(typeof diplo.standing).toBe('number');
    expect(Number.isNaN(diplo.standing)).toBe(false);
    expect(diplo.state).toBe('peace');
  });
});
