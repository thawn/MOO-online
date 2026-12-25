import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';
import {
  FleetsRepo,
  PlanetsRepo,
  PlayersRepo,
  ShipsRepo,
  ShipDesignsRepo,
  StarsRepo,
} from './integrationFixtures.js';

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
// POST /api/move_ship
// ================================================================

describe('POST /api/move_ship', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let shipId: number;
  let star1Id: number;
  let star2Id: number;
  let closeStarId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    const { star1, star2 } = await seedMinimalGame();
    star1Id = star1.id;
    star2Id = star2.id;
    // Close star within range of star1 (0.1, 0.1), distance ~0.058 < 0.1
    const [closeStar] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Close',
        x: 0.14,
        y: 0.14,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    closeStarId = closeStar.id;

    // Get a predefined FTL-capable design
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const ftlDesign = designs.find((d) => d.components.includes('ftl_drive')) ?? designs[0];

    // Spawn a ship at star1 for player 1
    const ship = await ShipsRepo.insert({
      name: 'Scout',
      owner_id: 1,
      design_id: ftlDesign.id,
      location_type: 'star',
      location_id: star1Id,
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

  it('initiates FTL transit to another star', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_star_id: closeStarId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().message).toMatch(/accepted/i);

    const updated = await ShipsRepo.getById(shipId);
    expect(updated?.location_type).toBe('transit');
    expect(updated?.dest_star_id).toBe(closeStarId);
  });

  it('rejects move of ship owned by another player', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 2, ship_id: shipId, dest_star_id: star2Id },
    });
    expect(res.statusCode).toBe(403);
  });

  it('rejects move with no destination', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects FTL move to unknown star', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_star_id: 9999 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('rejects redirect while in transit when player lacks redirect capability', async () => {
    const firstMove = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_star_id: closeStarId },
    });
    expect(firstMove.statusCode).toBe(200);

    const [star3] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Barnard',
        x: 0.12,
        y: 0.12,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const redirect = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_star_id: star3.id },
    });
    expect(redirect.statusCode).toBe(403);
  });

  it('allows redirect while in transit when player has redirect capability', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'can_redirect_ships', 1);

    const firstMove = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_star_id: closeStarId },
    });
    expect(firstMove.statusCode).toBe(200);

    const [star3] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Barnard',
        x: 0.12,
        y: 0.12,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const redirect = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_star_id: star3.id },
    });
    expect(redirect.statusCode).toBe(200);

    const updated = await ShipsRepo.getById(shipId);
    expect(updated?.location_type).toBe('transit');
    expect(updated?.dest_star_id).toBe(star3.id);
  });

  it('detaches and moves only the target ship when detach_from_fleet is set at a star', async () => {
    const fleet = await FleetsRepo.insert(1, 'Alpha');
    const lead = await ShipsRepo.getById(shipId);
    await ShipsRepo.update({ ...lead!, fleet_id: fleet.id });
    const mate = await ShipsRepo.insert({
      name: 'Wingman',
      owner_id: 1,
      design_id: lead!.design_id,
      location_type: 'star',
      location_id: star1Id,
      dest_star_id: null,
      transit_progress: 0,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: fleet.id,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: {
        currentPlayer: 1,
        ship_id: shipId,
        dest_star_id: closeStarId,
        detach_from_fleet: true,
      },
    });
    expect(res.statusCode).toBe(200);

    const moved = await ShipsRepo.getById(shipId);
    expect(moved?.fleet_id).toBeNull();
    expect(moved?.location_type).toBe('transit');
    expect(moved?.dest_star_id).toBe(closeStarId);

    const mateAfter = await ShipsRepo.getById(mate.id);
    expect(mateAfter?.fleet_id).toBe(fleet.id);
    expect(mateAfter?.location_type).toBe('star');
    expect(mateAfter?.dest_star_id).toBeNull();
  });

  it('detaches and redirects only the target ship when in a transit fleet', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'can_redirect_ships', 1);
    const fleet = await FleetsRepo.insert(1, 'Alpha');
    const lead = await ShipsRepo.getById(shipId);
    await ShipsRepo.update({
      ...lead!,
      fleet_id: fleet.id,
      location_type: 'transit',
      location_id: star1Id,
      dest_star_id: closeStarId,
      transit_progress: 0.3,
    });
    const mate = await ShipsRepo.insert({
      name: 'Wingman',
      owner_id: 1,
      design_id: lead!.design_id,
      location_type: 'transit',
      location_id: star1Id,
      dest_star_id: closeStarId,
      transit_progress: 0.3,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: fleet.id,
      origin_x: null,
      origin_y: null,
    });
    const [star3] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Barnard',
        x: 0.12,
        y: 0.12,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);

    const res = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: {
        currentPlayer: 1,
        ship_id: shipId,
        dest_star_id: star3.id,
        detach_from_fleet: true,
      },
    });
    expect(res.statusCode).toBe(200);

    const redirected = await ShipsRepo.getById(shipId);
    expect(redirected?.fleet_id).toBeNull();
    expect(redirected?.dest_star_id).toBe(star3.id);

    const mateAfter = await ShipsRepo.getById(mate.id);
    expect(mateAfter?.fleet_id).toBe(fleet.id);
    expect(mateAfter?.dest_star_id).toBe(closeStarId);
    expect(mateAfter?.transit_progress).toBe(0.3);
  });

  it('rejects moving to a planet in a different star system', async () => {
    const [planetAtOtherStar] = await PlanetsRepo.getByStarId(star2Id);
    const res = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_planet_id: planetAtOtherStar.id },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects moving from one planet to a planet in another star system', async () => {
    const [planetAtStar1] = await PlanetsRepo.getByStarId(star1Id);
    const [planetAtStar2] = await PlanetsRepo.getByStarId(star2Id);
    const existing = await ShipsRepo.getById(shipId);
    await ShipsRepo.update({
      ...existing!,
      location_type: 'planet',
      location_id: planetAtStar1.id,
      dest_star_id: null,
      transit_progress: 0,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_planet_id: planetAtStar2.id },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects FTL move to star beyond max_ship_range', async () => {
    // star2 is at (0.9, 0.9), player 1 owns star1 at (0.1, 0.1) — distance ~1.13, far beyond 0.1 range
    const res = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_star_id: star2Id },
    });
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.message).toMatch(/beyond maximum ship range/i);
  });

  it('allows FTL move to star within max_ship_range', async () => {
    // closeStar is at (0.14, 0.14), distance ~0.057 from star1 at (0.1, 0.1) — within 0.1 range
    const res = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_star_id: closeStarId },
    });
    expect(res.statusCode).toBe(200);
  });

  it('rejects redirect to star beyond max_ship_range even with redirect capability', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'can_redirect_ships', 1);

    // First move to close star (within range)
    const firstMove = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_star_id: closeStarId },
    });
    expect(firstMove.statusCode).toBe(200);

    // Try to redirect to distant star2 (beyond range)
    const redirect = await app.inject({
      method: 'POST',
      url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: shipId, dest_star_id: star2Id },
    });
    expect(redirect.statusCode).toBe(400);
    const body = redirect.json();
    expect(body.message).toMatch(/beyond maximum ship range/i);
  });
});

// ================================================================
// POST /api/cancel_ship_transit
// ================================================================

describe('POST /api/cancel_ship_transit', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let transitShipId: number;
  let originStarId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    const { star1, star2 } = await seedMinimalGame();
    originStarId = star1.id;

    // Grant Remote Redirect so transit cancellation is allowed
    await currentPool.execute('UPDATE players SET can_redirect_ships = 1 WHERE id = 1');

    // Create a scout design + ship in transit
    const design = await ShipDesignsRepo.create('Scout', 'small', ['ftl_drive'], 1);
    const ship = await ShipsRepo.insert({
      owner_id: 1,
      design_id: design.id,
      name: 'Scout 1',
      hp: 4,
      max_hp: 4,
      location_type: 'transit',
      location_id: star1.id,
      dest_star_id: star2.id,
      transit_progress: 0.3,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    transitShipId = ship.id;
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('returns ship to origin star and clears transit', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_ship_transit',
      payload: { currentPlayer: 1, ship_id: transitShipId },
    });
    expect(res.statusCode).toBe(200);
    const ship = await ShipsRepo.getById(transitShipId);
    expect(ship?.location_type).toBe('star');
    expect(ship?.location_id).toBe(originStarId);
    expect(ship?.dest_star_id).toBeNull();
    expect(ship?.transit_progress).toBe(0);
  });

  it('rejects if ship is not in transit', async () => {
    const existing = await ShipsRepo.getById(transitShipId);
    await ShipsRepo.update({
      ...existing!,
      location_type: 'star',
      dest_star_id: null,
      transit_progress: 0,
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_ship_transit',
      payload: { currentPlayer: 1, ship_id: transitShipId },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects when can_redirect_ships is not set', async () => {
    await currentPool.execute('UPDATE players SET can_redirect_ships = 0 WHERE id = 1');
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_ship_transit',
      payload: { currentPlayer: 1, ship_id: transitShipId },
    });
    expect(res.statusCode).toBe(403);
  });
});

// ================================================================
// POST /api/cancel_dispatched_ship
// ================================================================

describe('POST /api/cancel_dispatched_ship', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let destStarId: number;
  let shipId: number;
  let design: Awaited<ReturnType<typeof ShipDesignsRepo.create>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    const { star1, star2 } = await seedMinimalGame();
    starId = star1.id;
    destStarId = star2.id;
    design = await ShipDesignsRepo.create('Scout', 'small', ['ftl_drive'], 1);
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('returns ship to origin star when dispatched this turn', async () => {
    const ship = await ShipsRepo.insert({
      owner_id: 1,
      design_id: design.id,
      name: 'Scout 1',
      hp: 4,
      max_hp: 4,
      location_type: 'transit',
      location_id: starId,
      dest_star_id: destStarId,
      transit_progress: 0,
      is_retreating: false,
      dispatched_this_turn: 1,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    shipId = ship.id;

    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_dispatched_ship',
      payload: { currentPlayer: 1, ship_id: shipId },
    });
    expect(res.statusCode).toBe(200);

    // Ship must still exist — it was NOT deleted
    const updated = await ShipsRepo.getById(shipId);
    expect(updated).not.toBeNull();
    // Ship must be back at origin star with correct state
    expect(updated?.location_type).toBe('star');
    expect(updated?.location_id).toBe(starId);
    expect(updated?.dest_star_id).toBeNull();
    expect(updated?.transit_progress).toBe(0);
    expect(updated?.dispatched_this_turn).toBe(0);
  });

  it('rejects an arrived ship with a stale dispatch flag', async () => {
    const ship = await ShipsRepo.insert({
      owner_id: 1,
      design_id: design.id,
      name: 'Arrived Scout',
      hp: 4,
      max_hp: 4,
      location_type: 'star',
      location_id: destStarId,
      dest_star_id: null,
      transit_progress: 0,
      is_retreating: false,
      dispatched_this_turn: 1,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_dispatched_ship',
      payload: { currentPlayer: 1, ship_id: ship.id },
    });
    expect(res.statusCode).toBe(400);
    expect(await ShipsRepo.getById(ship.id)).toMatchObject({
      location_type: 'star',
      location_id: destStarId,
      dispatched_this_turn: 1,
    });
  });

  it('rejects if dispatched_this_turn = 0 (already past dispatch turn)', async () => {
    const ship = await ShipsRepo.insert({
      owner_id: 1,
      design_id: design.id,
      name: 'Scout 2',
      hp: 4,
      max_hp: 4,
      location_type: 'transit',
      location_id: starId,
      dest_star_id: destStarId,
      transit_progress: 0.5,
      is_retreating: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    shipId = ship.id;

    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_dispatched_ship',
      payload: { currentPlayer: 1, ship_id: shipId },
    });
    expect(res.statusCode).toBe(400);
    const still = await ShipsRepo.getById(shipId);
    expect(still).not.toBeNull();
  });

  it('rejects if ship belongs to another player', async () => {
    const ship = await ShipsRepo.insert({
      owner_id: 1,
      design_id: design.id,
      name: 'Scout 3',
      hp: 4,
      max_hp: 4,
      location_type: 'transit',
      location_id: starId,
      dest_star_id: destStarId,
      transit_progress: 0,
      is_retreating: false,
      dispatched_this_turn: 1,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    shipId = ship.id;

    const res = await app.inject({
      method: 'POST',
      url: '/api/cancel_dispatched_ship',
      payload: { currentPlayer: 2, ship_id: shipId },
    });
    expect(res.statusCode).toBe(403);
    const still = await ShipsRepo.getById(shipId);
    expect(still).not.toBeNull();
  });

  it('dispatched_this_turn flag is cleared after next_turn', async () => {
    const ship = await ShipsRepo.insert({
      owner_id: 1,
      design_id: design.id,
      name: 'Scout 4',
      hp: 4,
      max_hp: 4,
      location_type: 'transit',
      location_id: starId,
      dest_star_id: destStarId,
      transit_progress: 0,
      is_retreating: false,
      dispatched_this_turn: 1,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    shipId = ship.id;

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    const updated = await ShipsRepo.getById(shipId);
    expect(updated?.dispatched_this_turn).toBe(0);

    const cancelRes = await app.inject({
      method: 'POST',
      url: '/api/cancel_dispatched_ship',
      payload: { currentPlayer: 1, ship_id: shipId },
    });
    expect(cancelRes.statusCode).toBe(400);
  });
});
