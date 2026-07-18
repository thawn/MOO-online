/**
 * Integration tests for cancelSends route.
 *
 * Tests POST /api/cancel_sends endpoint which bulk cancels ships from transit
 * (by fleet_id) or orbit (by ship_ids) in a single request.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  buildApp,
  seedMinimalGame,
  PlanetsRepo,
  ShipsRepo,
  ShipDesignsRepo,
  PlayersRepo,
} from './integrationFixtures.js';

// -------------------------------------------------------------------
// Shared mutable pool — reassigned in beforeEach
// -------------------------------------------------------------------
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

// -------------------------------------------------------------------
// Test helpers
// -------------------------------------------------------------------
async function createShip(
  owner_id: number,
  location_type: string,
  location_id: number,
  fleet_id: number | null,
  dispatched_this_turn: number = 0
) {
  const designs = await ShipDesignsRepo.getForPlayer(owner_id);
  const designId = designs.length > 0 ? designs[0].id : 1;
  return ShipsRepo.insert({
    owner_id,
    name: 'TestShip',
    design_id: designId,
    location_type: location_type as any,
    location_id,
    dest_star_id: location_type === 'transit' ? 1 : null,
    transit_progress: location_type === 'transit' ? 0.5 : 0,
    hp: 100,
    max_hp: 100,
    is_retreating: false,
    dispatched_this_turn,
    is_blockading: false,
    fleet_id,
    origin_x: null,
    origin_y: null,
  });
}

describe('POST /api/cancel_sends', () => {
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

  // ── Validation ──────────────────────────────────────────

  it('rejects request without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { type: 'transit', fleet_id: 1 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/currentPlayer/i);
  });

  it('rejects invalid type', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'invalid' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/type/i);
  });

  it('rejects transit without fleet_id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'transit' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/fleet_id/i);
  });

  it('rejects orbit without ship_ids', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'orbit' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/ship_ids/i);
  });

  it('rejects orbit with empty ship_ids', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'orbit', ship_ids: [] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/ship_ids/i);
  });

  it('handles empty request body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/Request body is required/i);
  });

  // ── Transit: dispatched ships (no tech required) ───────

  it('cancels all dispatched ships in a fleet without redirect tech', async () => {
    const ship1 = await createShip(1, 'transit', 2, 1, 1);
    const ship2 = await createShip(1, 'transit', 2, 1, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'transit', fleet_id: 1 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().cancelled_count).toBe(2);

    const s1 = await ShipsRepo.getById(ship1.id);
    const s2 = await ShipsRepo.getById(ship2.id);
    expect(s1!.location_type).toBe('star');
    expect(s2!.location_type).toBe('star');
    expect(s1!.dest_star_id).toBe(null);
    expect(s2!.dest_star_id).toBe(null);
  });

  // ── Transit: regular transit ships (requires tech) ─────

  it('cancels regular transit ships when player has redirect tech', async () => {
    const ship1 = await createShip(1, 'transit', 2, 1, 0);
    const ship2 = await createShip(1, 'transit', 2, 1, 0);

    await PlayersRepo.updateColumnForOwner(1, 1, 'can_redirect_ships', 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'transit', fleet_id: 1 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().cancelled_count).toBe(2);

    expect((await ShipsRepo.getById(ship1.id))!.location_type).toBe('star');
    expect((await ShipsRepo.getById(ship2.id))!.location_type).toBe('star');
  });

  it('only cancels dispatched ships when player lacks redirect tech', async () => {
    const ship1 = await createShip(1, 'transit', 2, 1, 0);
    const ship2 = await createShip(1, 'transit', 2, 1, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'transit', fleet_id: 1 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().cancelled_count).toBe(1);

    expect((await ShipsRepo.getById(ship1.id))!.location_type).toBe('transit');
    expect((await ShipsRepo.getById(ship2.id))!.location_type).toBe('star');
  });

  it('returns 0 cancelled for empty fleet', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'transit', fleet_id: 999 },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().cancelled_count).toBe(0);
  });

  // ── Orbit ───────────────────────────────────────────────

  it('cancels multiple orbiting ships', async () => {
    const planet = await PlanetsRepo.getById(1);
    if (!planet) return;

    const ship1 = await createShip(1, 'planet', 1, null);
    const ship2 = await createShip(1, 'planet', 1, null);

    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'orbit', ship_ids: [ship1.id, ship2.id] },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().cancelled_count).toBe(2);

    const s1 = await ShipsRepo.getById(ship1.id);
    const s2 = await ShipsRepo.getById(ship2.id);
    expect(s1!.location_type).toBe('star');
    expect(s2!.location_type).toBe('star');
    expect(s1!.location_id).toBe(planet.star_id);
    expect(s2!.location_id).toBe(planet.star_id);
  });

  it('ignores ships not owned by current player', async () => {
    await ShipDesignsRepo.copyDefaultsForPlayer(2);
    const ship = await createShip(2, 'planet', 1, null);

    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'orbit', ship_ids: [ship.id] },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().cancelled_count).toBe(0);
    expect((await ShipsRepo.getById(ship.id))!.location_type).toBe('planet');
  });

  it('ignores ships not orbiting planets', async () => {
    const ship = await createShip(1, 'star', 1, null);

    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'orbit', ship_ids: [ship.id] },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().cancelled_count).toBe(0);
  });

  it('ignores non-existent ship IDs', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_sends',
      payload: { currentPlayer: 1, type: 'orbit', ship_ids: [99999] },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().cancelled_count).toBe(0);
  });
});
