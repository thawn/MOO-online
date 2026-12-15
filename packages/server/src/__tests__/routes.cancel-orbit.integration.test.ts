/**
 * Integration tests for cancelOrbit route.
 *
 * Tests POST /api/cancel_orbit endpoint which moves a ship from orbiting a planet
 * back to the star system.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  buildApp,
  seedMinimalGame,
  PlanetsRepo,
  ShipsRepo,
  ShipDesignsRepo,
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

describe('POST /api/cancel_orbit', () => {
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

  it('rejects request without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_orbit',
      payload: { ship_id: 1 },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/currentPlayer/i);
  });

  it('rejects request without ship_id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_orbit',
      payload: { currentPlayer: 1 },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/ship_id/i);
  });

  it('rejects invalid currentPlayer (non-integer)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_orbit',
      payload: { currentPlayer: 0.5, ship_id: 1 },
    });

    expect(res.statusCode).toBe(400);
  });

  it('rejects invalid currentPlayer (zero)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_orbit',
      payload: { currentPlayer: 0, ship_id: 1 },
    });

    expect(res.statusCode).toBe(400);
  });

  it('rejects invalid ship_id (non-integer)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_orbit',
      payload: { currentPlayer: 1, ship_id: 0.5 },
    });

    expect(res.statusCode).toBe(400);
  });

  it('rejects invalid ship_id (zero)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_orbit',
      payload: { currentPlayer: 1, ship_id: 0 },
    });

    expect(res.statusCode).toBe(400);
  });

  it('rejects request for non-existent ship', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_orbit',
      payload: { currentPlayer: 1, ship_id: 99999 },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json().message).toMatch(/Ship 99999 not found/i);
  });

  it('rejects when ship belongs to different player', async () => {
    // Copy designs for player 2
    await ShipDesignsRepo.copyDefaultsForPlayer(2);

    // Create a ship for player 2 orbiting a planet
    const planet2 = await PlanetsRepo.getNotOwnedBy(1);
    let planetId = 1;
    if (planet2.length > 0) {
      // Use planet 2 (player 2's homeworld from seed)
      planetId = 2;
    }

    const designs = await ShipDesignsRepo.getForPlayer(2);
    const designId = designs.length > 0 ? designs[0].id : 1;

    const inserted = await ShipsRepo.insert({
      owner_id: 2,
      name: 'OrbitingTestShip',
      design_id: designId,
      location_type: 'planet',
      location_id: planetId,
      dest_star_id: null,
      hp: 100,
      max_hp: 100,
      is_retreating: false,
      dispatched_this_turn: 0,
      transit_progress: 0,
      is_blockading: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_orbit',
      payload: { currentPlayer: 1, ship_id: inserted.id },
    });

    expect(res.statusCode).toBe(403);
  });

  it('rejects when ship is not orbiting a planet', async () => {
    // Get a ship that's not orbiting (seeded ships orbit their homeworld planets)
    // Let's create one orbiting star instead
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const designId = designs.length > 0 ? designs[0].id : 1;

    await ShipsRepo.insert({
      owner_id: 1,
      name: 'TransitShip',
      design_id: designId,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      hp: 100,
      max_hp: 100,
      is_retreating: false,
      dispatched_this_turn: 0,
      transit_progress: 0,
      is_blockading: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const ships = await ShipsRepo.getByOwner(1);
    const starShip = ships.find((s) => s.location_type === 'star');

    if (starShip) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/cancel_orbit',
        payload: { currentPlayer: 1, ship_id: starShip.id },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().message).toMatch(/not orbiting a planet/i);
    }
  });

  it('successfully cancels orbit on a player-owned ship at planet', async () => {
    // Get player 1's planet (planet 1 from seed)
    const planet1 = await PlanetsRepo.getById(1);
    if (!planet1) {
      return; // Planet doesn't exist, skip
    }

    const designs = await ShipDesignsRepo.getForPlayer(1);
    const designId = designs.length > 0 ? designs[0].id : 1;

    const inserted = await ShipsRepo.insert({
      owner_id: 1,
      name: 'OrbitingShip',
      design_id: designId,
      location_type: 'planet',
      location_id: 1,
      dest_star_id: null,
      hp: 100,
      max_hp: 100,
      is_retreating: false,
      dispatched_this_turn: 0,
      transit_progress: 0,
      is_blockading: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_orbit',
      payload: { currentPlayer: 1, ship_id: inserted.id },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toBe('Ship recalled from orbit');

    // Verify ship was moved back to star
    const updatedShip = await ShipsRepo.getById(inserted.id);
    expect(updatedShip).not.toBeNull();
    expect(updatedShip!.location_type).toBe('star');
    expect(updatedShip!.location_id).toBe(planet1.star_id);
  });

  it('handles empty request body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_orbit',
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/Request body is required/i);
  });
});
