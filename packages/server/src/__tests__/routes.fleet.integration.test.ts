/**
 * Integration tests for fleet-related API routes.
 *
 * Tests /api/merge_fleets, /api/combine_ships, /api/assign_to_fleet,
 * /api/disband_fleet, /api/remove_from_fleet, /api/fleet_rename.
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
const { FleetsRepo }      = await import('../db/repositories/FleetsRepo.js');
const { ShipDesignsRepo } = await import('../db/repositories/ShipDesignsRepo.js');

const { combineShipsRoute }     = await import('../routes/combineShips.js');
const { assignToFleetRoute }    = await import('../routes/assignToFleet.js');
const { disbandFleetRoute }     = await import('../routes/disbandFleet.js');
const { removeFromFleetRoute }  = await import('../routes/removeFromFleet.js');
const { fleetRenameRoute }      = await import('../routes/fleetRename.js');
const { mergeFleetsRoute }      = await import('../routes/mergeFleets.js');

async function buildApp() {
  const app = Fastify({ logger: false });
  await app.register(combineShipsRoute);
  await app.register(assignToFleetRoute);
  await app.register(disbandFleetRoute);
  await app.register(removeFromFleetRoute);
  await app.register(fleetRenameRoute);
  await app.register(mergeFleetsRoute);
  app.get('/api/health', async () => ({ status: 'ok' }));
  await app.ready();
  return app;
}

async function seedGame() {
  await PlayersRepo.createPlayers(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);
  const [star1] = await StarsRepo.insertMany([{ type: 'yellow', name: 'Sol', x: 0.1, y: 0.1 }]);
  await PlanetsRepo.insertMany([
    { star_id: star1.id, name: 'Earth', environment: 'terran', size: 'medium', special: 'none', max_pop: 9.6, owner_id: 1, population: 2, industry: 50, troops: 0 },
  ]);
  return { star1 };
}

/** Helper: create a ship for player 1 at star1, returns the ship. */
async function createShipForP1(starId: number, name: string) {
  const designs = await ShipDesignsRepo.getForPlayer(1);
  const scoutDesign = designs.find((d) => d.name === 'Scout')!;
  return ShipsRepo.insert({
    name, owner_id: 1, design_id: scoutDesign.id,
    location_type: 'star', location_id: starId, dest_star_id: null,
    transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
  });
}

async function createFleetForPlayer(ownerId: number, name: string) {
  return FleetsRepo.insert(ownerId, name);
}

// ================================================================
// POST /api/merge_fleets
// ================================================================

describe('POST /api/merge_fleets', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let star1: Awaited<ReturnType<typeof seedGame>>['star1'];

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    ({ star1 } = await seedGame());
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/merge_fleets',
      payload: { source_fleet_id: 1, target_fleet_id: 2 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when source_fleet_id missing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/merge_fleets',
      payload: { currentPlayer: 1, target_fleet_id: 2 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when target_fleet_id missing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/merge_fleets',
      payload: { currentPlayer: 1, source_fleet_id: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when source equals target', async () => {
    const fleet = await createFleetForPlayer(1, 'Fleet Alpha');
    const res = await app.inject({
      method: 'POST',
      url: '/api/merge_fleets',
      payload: { currentPlayer: 1, source_fleet_id: fleet.id, target_fleet_id: fleet.id },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 404 when source fleet not found', async () => {
    await createFleetForPlayer(1, 'Target');
    const res = await app.inject({
      method: 'POST',
      url: '/api/merge_fleets',
      payload: { currentPlayer: 1, source_fleet_id: 999, target_fleet_id: 1 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 404 when target fleet not found', async () => {
    const source = await createFleetForPlayer(1, 'Source');
    const res = await app.inject({
      method: 'POST',
      url: '/api/merge_fleets',
      payload: { currentPlayer: 1, source_fleet_id: source.id, target_fleet_id: 999 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 403 when source fleet belongs to another player', async () => {
    const source = await createFleetForPlayer(2, 'Enemy Fleet');
    const target = await createFleetForPlayer(1, 'My Fleet');
    const res = await app.inject({
      method: 'POST',
      url: '/api/merge_fleets',
      payload: { currentPlayer: 1, source_fleet_id: source.id, target_fleet_id: target.id },
    });
    expect(res.statusCode).toBe(403);
  });

  it('returns 403 when target fleet belongs to another player', async () => {
    const source = await createFleetForPlayer(1, 'My Source');
    const target = await createFleetForPlayer(2, 'Enemy Fleet');
    const res = await app.inject({
      method: 'POST',
      url: '/api/merge_fleets',
      payload: { currentPlayer: 1, source_fleet_id: source.id, target_fleet_id: target.id },
    });
    expect(res.statusCode).toBe(403);
  });

  it('returns 400 when source fleet has no ships', async () => {
    const source = await createFleetForPlayer(1, 'Empty');
    const target = await createFleetForPlayer(1, 'Target');
    const res = await app.inject({
      method: 'POST',
      url: '/api/merge_fleets',
      payload: { currentPlayer: 1, source_fleet_id: source.id, target_fleet_id: target.id },
    });
    expect(res.statusCode).toBe(400);
  });

  it('merges source fleet ships into target fleet and deletes source', async () => {
    const source = await createFleetForPlayer(1, 'Source');
    const target = await createFleetForPlayer(1, 'Target');

    await createShipForP1(star1.id, 'P1-A');
    await ShipsRepo.assignFleet([1], source.id);
    await createShipForP1(star1.id, 'P1-B');
    await ShipsRepo.assignFleet([2], target.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/merge_fleets',
      payload: { currentPlayer: 1, source_fleet_id: source.id, target_fleet_id: target.id },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toBe('Fleets merged successfully');

    // Source fleet should be deleted
    const deleted = await FleetsRepo.getById(source.id);
    expect(deleted).toBeNull();

    // Ship from source should now be in target fleet
    const shipA = await ShipsRepo.getById(1);
    expect(shipA?.fleet_id).toBe(target.id);

    // Ship B should still be in target fleet
    const shipB = await ShipsRepo.getById(2);
    expect(shipB?.fleet_id).toBe(target.id);
  });

  it('merges multiple ships from source into target', async () => {
    const source = await createFleetForPlayer(1, 'Source');
    const target = await createFleetForPlayer(1, 'Target');

    await createShipForP1(star1.id, 'P1-A');
    await createShipForP1(star1.id, 'P1-B');
    await createShipForP1(star1.id, 'P1-C');
    await ShipsRepo.assignFleet([1, 2, 3], source.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/merge_fleets',
      payload: { currentPlayer: 1, source_fleet_id: source.id, target_fleet_id: target.id },
    });
    expect(res.statusCode).toBe(200);

    const ships = await ShipsRepo.getByFleetId(target.id);
    expect(ships.length).toBe(3);

    const sourceShips = await ShipsRepo.getByFleetId(source.id);
    expect(sourceShips.length).toBe(0);

    const deleted = await FleetsRepo.getById(source.id);
    expect(deleted).toBeNull();
  });
});

// ================================================================
// POST /api/combine_ships
// ================================================================

describe('POST /api/combine_ships', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let star1: Awaited<ReturnType<typeof seedGame>>['star1'];

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    ({ star1 } = await seedGame());
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/combine_ships',
      payload: { ship_ids: [1, 2] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 with fewer than 2 ship_ids', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/combine_ships',
      payload: { currentPlayer: 1, ship_ids: [1] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 403 when not all ships belong to player', async () => {
    await createShipForP1(star1.id, 'Mine');
    await createShipForP1(star1.id, 'Not Mine');
    const ships = await ShipsRepo.getAll();
    const other = ships.find((s: any) => s.owner_id !== 1);
    const mine = ships.find((s: any) => s.owner_id === 1);
    if (!other || !mine) return;
    await ShipsRepo.updateColumn(other.id, 'owner_id', 2);

    const res = await app.inject({
      method: 'POST', url: '/api/combine_ships',
      payload: { currentPlayer: 1, ship_ids: [mine.id, other.id] },
    });
    expect(res.statusCode).toBe(403);
  });

  it('combines ships into a new fleet', async () => {
    await createShipForP1(star1.id, 'P1-A');
    await createShipForP1(star1.id, 'P1-B');

    const res = await app.inject({
      method: 'POST', url: '/api/combine_ships',
      payload: { currentPlayer: 1, ship_ids: [1, 2] },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toBe('Ships combined into fleet');
    expect(body.fleet_id).toBeDefined();

    const fleet = await FleetsRepo.getById(body.fleet_id);
    expect(fleet).toBeDefined();
    expect(fleet!.owner_id).toBe(1);

    const ships = await ShipsRepo.getByFleetId(body.fleet_id);
    expect(ships.length).toBe(2);
  });
});

// ================================================================
// POST /api/assign_to_fleet
// ================================================================

describe('POST /api/assign_to_fleet', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let star1: Awaited<ReturnType<typeof seedGame>>['star1'];

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    ({ star1 } = await seedGame());
  });

  it('returns 400 without fleet_id', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/assign_to_fleet',
      payload: { currentPlayer: 1, ship_ids: [1] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 404 when fleet not found', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/assign_to_fleet',
      payload: { currentPlayer: 1, ship_ids: [1], fleet_id: 999 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 403 when fleet does not belong to player', async () => {
    await createFleetForPlayer(2, 'Enemy Fleet');
    await createShipForP1(star1.id, 'P1-A');
    const res = await app.inject({
      method: 'POST', url: '/api/assign_to_fleet',
      payload: { currentPlayer: 1, ship_ids: [1], fleet_id: 1 },
    });
    expect(res.statusCode).toBe(403);
  });

  it('assigns ships to an existing fleet', async () => {
    await createShipForP1(star1.id, 'P1-A');
    const fleet = await createFleetForPlayer(1, 'Test Fleet');
    await ShipsRepo.unassignFleet(1);

    const res = await app.inject({
      method: 'POST', url: '/api/assign_to_fleet',
      payload: { currentPlayer: 1, ship_ids: [1], fleet_id: fleet.id },
    });
    expect(res.statusCode).toBe(200);

    const ship = await ShipsRepo.getById(1);
    expect(ship?.fleet_id).toBe(fleet.id);
  });
});

// ================================================================
// POST /api/remove_from_fleet
// ================================================================

describe('POST /api/remove_from_fleet', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedGame();
  });

  it('removes a ship from its fleet', async () => {
    const fleet = await FleetsRepo.insert(1, 'Test');
    const ship = await ShipsRepo.insert({
      name: 'Solo', owner_id: 1, design_id: 1,
      location_type: 'star', location_id: 1, dest_star_id: null,
      transit_progress: 0, hp: 10, max_hp: 10, is_retreating: false, fleet_id: fleet.id, origin_x: null, origin_y: null,
    });

    const res = await app.inject({
      method: 'POST', url: '/api/remove_from_fleet',
      payload: { currentPlayer: 1, ship_id: ship.id },
    });
    expect(res.statusCode).toBe(200);

    const updated = await ShipsRepo.getById(ship.id);
    expect(updated?.fleet_id).toBeNull();
  });
});

// ================================================================
// POST /api/disband_fleet
// ================================================================

describe('POST /api/disband_fleet', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedGame();
  });

  it('returns 403 when fleet does not belong to player', async () => {
    await FleetsRepo.insert(2, 'Enemy Fleet');
    const res = await app.inject({
      method: 'POST', url: '/api/disband_fleet',
      payload: { currentPlayer: 1, fleet_id: 1 },
    });
    expect(res.statusCode).toBe(403);
  });

  it('disbands fleet and unassigns ships', async () => {
    const fleet = await FleetsRepo.insert(1, 'Disband Me');
    const ship = await ShipsRepo.insert({
      name: 'Member', owner_id: 1, design_id: 1,
      location_type: 'star', location_id: 1, dest_star_id: null,
      transit_progress: 0, hp: 10, max_hp: 10, is_retreating: false, fleet_id: fleet.id, origin_x: null, origin_y: null,
    });

    const res = await app.inject({
      method: 'POST', url: '/api/disband_fleet',
      payload: { currentPlayer: 1, fleet_id: fleet.id },
    });
    expect(res.statusCode).toBe(200);

    const deleted = await FleetsRepo.getById(fleet.id);
    expect(deleted).toBeNull();

    const updatedShip = await ShipsRepo.getById(ship.id);
    expect(updatedShip?.fleet_id).toBeNull();
  });
});

// ================================================================
// POST /api/fleet_rename
// ================================================================

describe('POST /api/fleet_rename', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedGame();
  });

  it('returns 403 when fleet does not belong to player', async () => {
    await FleetsRepo.insert(2, 'Enemy Fleet');
    const res = await app.inject({
      method: 'POST', url: '/api/fleet_rename',
      payload: { currentPlayer: 1, fleet_id: 1, name: 'New Name' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('renames a fleet', async () => {
    const fleet = await FleetsRepo.insert(1, 'Old Name');
    const res = await app.inject({
      method: 'POST', url: '/api/fleet_rename',
      payload: { currentPlayer: 1, fleet_id: fleet.id, name: 'New Name' },
    });
    expect(res.statusCode).toBe(200);

    const updated = await FleetsRepo.getById(fleet.id);
    expect(updated?.name).toBe('New Name');
  });
});
