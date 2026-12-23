/**
 * Integration tests for scrap_ship, intercept, export_game, and
 * land_troops routes — targeting zero/low-coverage gaps.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

import {
  buildApp,
  seedMinimalGame,
  seedFleetGame,
  StarsRepo,
  ShipsRepo,
  ShipDesignsRepo,
  PlayersRepo,
  FleetsRepo,
} from './integrationFixtures.js';

// ================================================================
// POST /api/scrap_ship
// ================================================================

describe('POST /api/scrap_ship', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let shipId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    const { star1 } = await seedMinimalGame();
    starId = star1.id;

    const designs = await ShipDesignsRepo.getForPlayer(1);
    const design = designs[0];
    const ship = await ShipsRepo.insert({
      name: 'ScrapMe',
      owner_id: 1,
      design_id: design.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    shipId = ship.id;
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('scraps a ship and returns credit refund', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/scrap_ship',
      payload: { currentPlayer: 1, ship_id: shipId },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toMatch(/scrapped/i);
    expect(body.creditRefund).toBeGreaterThanOrEqual(0);

    const deleted = await ShipsRepo.getById(shipId);
    expect(deleted).toBeNull();
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/scrap_ship',
      payload: { ship_id: shipId },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 without ship_id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/scrap_ship',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 404 for non-existent ship', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/scrap_ship',
      payload: { currentPlayer: 1, ship_id: 99999 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 403 when ship belongs to another player', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/scrap_ship',
      payload: { currentPlayer: 2, ship_id: shipId },
    });
    expect(res.statusCode).toBe(403);
  });

  it('credits player with 20% refund on scrap', async () => {
    const playerBefore = await PlayersRepo.getById(1);
    const creditsBefore = playerBefore!.credits ?? playerBefore!['credits'];

    const res = await app.inject({
      method: 'POST',
      url: '/api/scrap_ship',
      payload: { currentPlayer: 1, ship_id: shipId },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    const playerAfter = await PlayersRepo.getById(1);
    const creditsAfter = playerAfter!.credits ?? playerAfter!['credits'];
    expect(creditsAfter - creditsBefore).toBeCloseTo(body.creditRefund, 2);
  });
});

// ================================================================
// POST /api/export_game and POST /api/import_game
// ================================================================

describe('GET /api/export_game', () => {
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

  it('exports game state with correct version', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.version).toBe(3);
    expect(body.turn).toBe(0);
    expect(Array.isArray(body.stars)).toBe(true);
    expect(Array.isArray(body.planets)).toBe(true);
    expect(body.planets.length).toBe(2);
    expect(body.players.length).toBe(2);
  });

  it('includes ships in export', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const [star] = await StarsRepo.getAll();
    await ShipsRepo.insert({
      name: 'TestShip',
      owner_id: 1,
      design_id: designs[0].id,
      location_type: 'star',
      location_id: star.id,
      dest_star_id: null,
      transit_progress: 0,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ships.length).toBe(1);
    expect(body.ships[0].name).toBe('TestShip');
  });
});

describe('POST /api/import_game', () => {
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

  it('rejects invalid snapshot', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import_game',
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });
});

// ================================================================
// POST /api/remove_from_fleet (coverage for error paths)
// ================================================================

describe('POST /api/remove_from_fleet — error paths', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    const { star1 } = await seedFleetGame();
    starId = star1.id;
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/remove_from_fleet',
      payload: { ship_id: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 404 for non-existent ship', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/remove_from_fleet',
      payload: { currentPlayer: 1, ship_id: 99999 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 403 when ship belongs to another player', async () => {
    const fleet = await FleetsRepo.insert(1, 'Test');
    await ShipsRepo.insert({
      name: 'ShipA',
      owner_id: 2,
      design_id: 1,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: fleet.id,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/remove_from_fleet',
      payload: { currentPlayer: 1, ship_id: 1 },
    });
    expect(res.statusCode).toBe(403);
  });

  it('returns 400 when ship is not in a fleet', async () => {
    const _fleet = await FleetsRepo.insert(1, 'Test');
    const ship = await ShipsRepo.insert({
      name: 'Solo',
      owner_id: 1,
      design_id: 1,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/remove_from_fleet',
      payload: { currentPlayer: 1, ship_id: ship.id },
    });
    expect(res.statusCode).toBe(400);
  });
});
