/**
 * Integration tests for diplomatic state persistence.
 *
 * Verifies the full lifecycle: combat → persist (war) → decay (alert) → peace.
 *
 * Note: Diplomatic states are only returned for opponents that have been
 * encountered (combat has occurred at least once).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';
import { ShipsRepo, ShipDesignsRepo } from './integrationFixtures.js';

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

function setupCombat(app: Awaited<ReturnType<typeof buildApp>>) {
  return async () => {
    await currentPool.execute('UPDATE players SET surrender_chance = 1.0 WHERE id = 2');

    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const p1Destroyer = designs1.find(d => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P1Destroyer', owner_id: 1, design_id: p1Destroyer.id,
      location_type: 'star', location_id: 1, dest_star_id: null, transit_progress: 0,
      hp: 60, max_hp: 60, is_retreating: false, is_blockading: false,
      dispatched_this_turn: 0, fleet_id: null, origin_x: null, origin_y: null,
    });

    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const p2Destroyer = designs2.find(d => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P2Destroyer', owner_id: 2, design_id: p2Destroyer.id,
      location_type: 'star', location_id: 1, dest_star_id: null, transit_progress: 0,
      hp: 5, max_hp: 5, is_retreating: false, is_blockading: false,
      dispatched_this_turn: 0, fleet_id: null, origin_x: null, origin_y: null,
    });
  };
}

function getState(res: { body: string }) {
  const body = JSON.parse(res.body);
  return body.diplomaticStates?.[2] || 'no-opponent';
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
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('war');

    // Turn 2: no combat → war decays to alert
    turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('alert');

    // Turns 3-10: no combat → still alert
    for (let i = 0; i < 8; i++) {
      turn = await app.inject({
        method: 'POST', url: '/api/next_turn',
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
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('war');

    // Turn 2: no combat → alert
    turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('alert');

    // Need 10 turns of no combat from alert → peace
    for (let i = 0; i < 10; i++) {
      turn = await app.inject({
        method: 'POST', url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(turn.statusCode).toBe(200);
    }

    // Stale should now be >= 10 → peace
    turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('peace');
  });

  it('war state resets stale when combat resumes after alert', async () => {
    await setupCombatShips();

    // Turn 1: combat → war
    let turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('war');

    // Turn 2: no combat → alert
    turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('alert');

    // Turn 3: more time passes → still alert
    turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('alert');

    // Add ships for combat again → war resets stale to 0
    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const p1Destroyer = designs1.find(d => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P1Destroyer2', owner_id: 1, design_id: p1Destroyer.id,
      location_type: 'star', location_id: 1, dest_star_id: null, transit_progress: 0,
      hp: 60, max_hp: 60, is_retreating: false, is_blockading: false,
      dispatched_this_turn: 0, fleet_id: null, origin_x: null, origin_y: null,
    });

    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const p2Destroyer = designs2.find(d => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P2Destroyer2', owner_id: 2, design_id: p2Destroyer.id,
      location_type: 'star', location_id: 1, dest_star_id: null, transit_progress: 0,
      hp: 5, max_hp: 5, is_retreating: false, is_blockading: false,
      dispatched_this_turn: 0, fleet_id: null, origin_x: null, origin_y: null,
    });

    // Combat → war again
    turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('war');

    // No combat → alert (stale was reset to 0)
    turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(getState(turn)).toBe('alert');
  });

  it('combat on alternate turns keeps war state', async () => {
    await setupCombatShips();

    // Combat
    let turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(getState(turn)).toBe('war');

    // No combat → alert
    turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(getState(turn)).toBe('alert');

    // Add ships for combat again → war
    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const p1Destroyer = designs1.find(d => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P1Destroyer3', owner_id: 1, design_id: p1Destroyer.id,
      location_type: 'star', location_id: 1, dest_star_id: null, transit_progress: 0,
      hp: 60, max_hp: 60, is_retreating: false, is_blockading: false,
      dispatched_this_turn: 0, fleet_id: null, origin_x: null, origin_y: null,
    });

    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const p2Destroyer = designs2.find(d => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'P2Destroyer3', owner_id: 2, design_id: p2Destroyer.id,
      location_type: 'star', location_id: 1, dest_star_id: null, transit_progress: 0,
      hp: 5, max_hp: 5, is_retreating: false, is_blockading: false,
      dispatched_this_turn: 0, fleet_id: null, origin_x: null, origin_y: null,
    });

    // Combat → war
    turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(getState(turn)).toBe('war');

    // No combat → alert
    turn = await app.inject({
      method: 'POST', url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(getState(turn)).toBe('alert');
  });
});
