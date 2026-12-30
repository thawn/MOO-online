/**
 * Integration tests for ship-related API routes (design, build queue, game state).
 *
 * Move tests: routes.move-ship.integration.test.ts
 * Colonize tests: routes.colonize.integration.test.ts
 * Visibility tests: routes.ship-visibility.integration.test.ts
 * Ship production tests: next-turn.ship-production.integration.test.ts
 * Ship repair tests: next-turn.ship-repair.integration.test.ts
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';
import {
  PlanetsRepo,
  ShipsRepo,
  ShipDesignsRepo,
  ShipBuildQueueRepo,
  StarsRepo,
} from './integrationFixtures.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';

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

// ================================================================
// POST /api/create_ship_design
// ================================================================

describe('POST /api/create_ship_design', () => {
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

  it('creates a valid ship design', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/create_ship_design',
      payload: {
        currentPlayer: 1,
        name: 'My Scout',
        hull_size: 'small',
        components: ['ftl_drive', 'weapon_laser'],
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toBe('Ship design created');
    expect(body.design.name).toBe('My Scout');
    expect(body.design.hull_size).toBe('small');
    expect(body.design.components).toEqual(['ftl_drive', 'weapon_laser']);
    expect(body.design.owner_id).toBe(1);
  });

  it('rejects invalid hull_size', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/create_ship_design',
      payload: {
        currentPlayer: 1,
        name: 'Bad',
        hull_size: 'nonexistent',
        components: [],
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/Invalid ship design/i);
  });

  it('rejects design where colony_pod is not the only component on a tiny hull', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/create_ship_design',
      payload: {
        currentPlayer: 1,
        name: 'Bad',
        hull_size: 'tiny',
        components: ['colony_pod', 'weapon_laser'],
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when currentPlayer is missing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/create_ship_design',
      payload: { name: 'X', hull_size: 'small', components: [] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects designs with more than one shield component', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/create_ship_design',
      payload: {
        currentPlayer: 1,
        name: 'Double Shield',
        hull_size: 'medium',
        components: ['shield_deflector', 'shield_deflector'],
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/Invalid ship design/i);
    expect(res.json().message).toMatch(/Only one shield component allowed per ship/i);
  });
});

// ================================================================
// POST /api/build_ship
// ================================================================

describe('POST /api/build_ship', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let designId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    const { star1 } = await seedMinimalGame();
    starId = star1.id;

    // Get a predefined design
    const designs = await ShipDesignsRepo.getForPlayer(1);
    designId = designs[0].id;
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('adds a ship to the build queue', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/build_ship',
      payload: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toMatch(/queued/i);
    expect(body.queue_item_id).toBeGreaterThan(0);

    // Verify the item is on an owned planet at this star
    const planetId = (await PlanetsRepo.getByOwner(1))[0].id;
    const queue = await ShipBuildQueueRepo.getByPlanet(planetId);
    expect(queue).toHaveLength(1);
    expect(queue[0].design_id).toBe(designId);
  });

  it('rejects if player has no owned planet at star', async () => {
    const { star2 } = await seedMinimalGame();
    const res = await app.inject({
      method: 'POST',
      url: '/api/build_ship',
      payload: { currentPlayer: 1, star_id: star2.id, design_id: designId },
    });
    expect(res.statusCode).toBe(403);
  });
});

// ── POST /api/remove_build_queue_item ──────────────────────────────────────

describe('POST /api/remove_build_queue_item', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let planetId: number;
  let queueItemId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    const { star1 } = await seedMinimalGame();
    const planets = await PlanetsRepo.getByStarId(star1.id);
    planetId = planets[0].id;
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const item = await ShipBuildQueueRepo.enqueue(planetId, designs[0].id);
    queueItemId = item.id;
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('removes a queue item the player owns', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/remove_build_queue_item',
      payload: { currentPlayer: 1, queue_item_id: queueItemId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().message).toMatch(/removed/i);
    const queue = await ShipBuildQueueRepo.getByPlanet(planetId);
    expect(queue).toHaveLength(0);
  });

  it('returns 404 for non-existent queue item', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/remove_build_queue_item',
      payload: { currentPlayer: 1, queue_item_id: 9999 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 403 when player does not own the planet', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/remove_build_queue_item',
      payload: { currentPlayer: 2, queue_item_id: queueItemId },
    });
    expect(res.statusCode).toBe(403);
  });
});

// ── POST /api/reorder_build_queue ─────────────────────────────────────────

describe('POST /api/reorder_build_queue', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let planetId: number;
  let itemIds: number[];

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    const { star1 } = await seedMinimalGame();
    starId = star1.id;
    const planets = await PlanetsRepo.getByStarId(star1.id);
    planetId = planets[0].id;
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const item1 = await ShipBuildQueueRepo.enqueue(planetId, designs[0].id);
    const item2 = await ShipBuildQueueRepo.enqueue(planetId, designs[0].id);
    const item3 = await ShipBuildQueueRepo.enqueue(planetId, designs[0].id);
    itemIds = [item1.id, item2.id, item3.id];
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('reorders queue items', async () => {
    const newOrder = [itemIds[2], itemIds[0], itemIds[1]];
    const res = await app.inject({
      method: 'POST',
      url: '/api/reorder_build_queue',
      payload: { currentPlayer: 1, star_id: starId, ordered_ids: newOrder },
    });
    expect(res.statusCode).toBe(200);
    const queue = await ShipBuildQueueRepo.getByPlanet(planetId);
    expect(queue.map((i) => i.id)).toEqual(newOrder);
  });

  it('rejects if ordered_ids do not match the current queue', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/reorder_build_queue',
      payload: { currentPlayer: 1, star_id: starId, ordered_ids: [itemIds[0], itemIds[1]] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 403 when player does not own a planet at the star', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/reorder_build_queue',
      payload: { currentPlayer: 2, star_id: starId, ordered_ids: itemIds },
    });
    expect(res.statusCode).toBe(403);
  });
});

// ================================================================
// store_user_input ships table
// ================================================================

describe('store_user_input handles ships table', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let shipId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    const { star1 } = await seedMinimalGame();

    const designs = await ShipDesignsRepo.getForPlayer(1);
    const ship = await ShipsRepo.insert({
      name: 'Scout',
      owner_id: 1,
      design_id: designs[0].id,
      location_type: 'star',
      location_id: star1.id,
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
    currentPool.close();
  });

  it('updates ship name via store_user_input', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 1,
        ships: { [shipId]: { name: 'Renamed Scout' } },
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toBe(1);

    const updated = await ShipsRepo.getById(shipId);
    expect(updated?.name).toBe('Renamed Scout');
  });

  it('rejects ship update for different player', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 2,
        ships: { [shipId]: { name: 'Hacked' } },
      },
    });
    expect(res.statusCode).toBe(403);
  });
});

// ================================================================
// GameState includes ships
// ================================================================

describe('GET /api/get_player_game_data includes ships', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    const { star1 } = await seedMinimalGame();

    const designs = await ShipDesignsRepo.getForPlayer(1);
    await ShipsRepo.insert({
      name: 'Scout',
      owner_id: 1,
      design_id: designs[0].id,
      location_type: 'star',
      location_id: star1.id,
      dest_star_id: null,
      transit_progress: 0,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('includes ships.own in game state', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ships).toBeDefined();
    expect(body.ships.own).toHaveLength(1);
    expect(body.ships.own[0].name).toBe('Scout');
    expect(body.ships.detected).toEqual([]);
    expect(body.ships.spotted).toEqual([]);
  });

  it('includes config.shipDesigns', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    const body = res.json();
    expect(Array.isArray(body.config.shipDesigns)).toBe(true);
    expect(body.config.shipDesigns.length).toBeGreaterThan(0);
  });

  it('treats own ship parked at a planet as visibility for that planet star', async () => {
    const [remoteStar] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Rigel',
        x: 0.3,
        y: 0.3,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const [remotePlanet] = await PlanetsRepo.insertMany([
      {
        star_id: remoteStar.id,
        name: 'Rigel II',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
    ]);
    const designs = await ShipDesignsRepo.getForPlayer(1);
    await ShipsRepo.insert({
      name: 'Outpost Scout',
      owner_id: 1,
      design_id: designs[0].id,
      location_type: 'planet',
      location_id: remotePlanet.id,
      dest_star_id: null,
      transit_progress: 0,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    await ExploredStarsRepo.markExplored(1, [remoteStar.id]);
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    const exploredPlanets = Object.values(body.planets.explored) as Array<{
      id: number;
      star_id: number;
    }>;
    expect(exploredPlanets.some((p) => p.id === remotePlanet.id)).toBe(true);
  });
});

describe('galaxy-wide ship design name uniqueness', () => {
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

  it('rejects a name already used by another player', async () => {
    const first = await app.inject({
      method: 'POST',
      url: '/api/create_ship_design',
      payload: {
        currentPlayer: 1,
        name: 'Galaxy Unique',
        hull_size: 'small',
        components: ['ftl_drive', 'weapon_laser'],
      },
    });
    expect(first.statusCode).toBe(200);

    const second = await app.inject({
      method: 'POST',
      url: '/api/create_ship_design',
      payload: {
        currentPlayer: 2,
        name: 'galaxy unique',
        hull_size: 'small',
        components: ['ftl_drive', 'weapon_laser'],
      },
    });
    expect(second.statusCode).toBe(409);
  });

  it('rejects names matching a default design', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/create_ship_design',
      payload: {
        currentPlayer: 1,
        name: 'Scout',
        hull_size: 'small',
        components: ['ftl_drive'],
      },
    });
    expect(res.statusCode).toBe(409);
  });
});
