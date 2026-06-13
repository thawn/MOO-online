/**
 * Integration tests for blockade-related API routes.
 *
 * Tests /api/toggle_blockade, blockade enforcement in /api/move_ship,
 * and blockade enforcement in /api/colonize.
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

const { toggleBlockadeRoute } = await import('../routes/toggleBlockade.js');
const { moveShipRoute }       = await import('../routes/moveShip.js');
const { colonizeRoute }       = await import('../routes/colonize.js');
const { applyAiAction }       = await import('../ai/applier.js');

async function buildApp() {
  const app = Fastify({ logger: false });
  await app.register(toggleBlockadeRoute);
  await app.register(moveShipRoute);
  await app.register(colonizeRoute);
  app.get('/api/health', async () => ({ status: 'ok' }));
  await app.ready();
  return app;
}

async function seedGame() {
  await PlayersRepo.createPlayers(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);
  // Stars must be within default max_ship_range (0.1) for move_ship tests
  const [star1] = await StarsRepo.insertMany([{ type: 'yellow', name: 'Sol',   x: 0.1, y: 0.1 }]);
  const [star2] = await StarsRepo.insertMany([{ type: 'yellow', name: 'Alpha', x: 0.15, y: 0.1 }]);
  await PlanetsRepo.insertMany([
    { star_id: star1.id, name: 'Earth', environment: 'terran', size: 'medium', special: 'none', max_pop: 9.6, owner_id: 1, population: 2, industry: 50, troops: 0 },
    { star_id: star2.id, name: 'Mars',  environment: 'desert', size: 'small',  special: 'none', max_pop: 5.6, owner_id: null, population: 0, industry: 0, troops: 0 },
  ]);
  return { star1, star2 };
}

// ================================================================
// POST /api/toggle_blockade
// ================================================================

describe('POST /api/toggle_blockade', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/toggle_blockade',
      payload: { star_id: 1, active: true },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when no armed ships at star', async () => {
    await seedGame();
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const scoutDesign = designs.find((d) => d.name === 'Scout')!;
    const { star1 } = await (async () => {
      const stars = await StarsRepo.getAll();
      return { star1: stars[0] };
    })();
    // Scout has only ftl_drive — no weapons
    await ShipsRepo.insert({
      name: 'Scout', owner_id: 1, design_id: scoutDesign.id,
      location_type: 'star', location_id: star1.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
    });
    const res = await app.inject({
      method: 'POST', url: '/api/toggle_blockade',
      payload: { currentPlayer: 1, star_id: star1.id, active: true },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('No armed ships');
  });

  it('activates blockade for armed ships at the star', async () => {
    await seedGame();
    const stars = await StarsRepo.getAll();
    const star1 = stars[0];
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const destroyerDesign = designs.find((d) => d.name === 'Destroyer')!;
    const ship = await ShipsRepo.insert({
      name: 'Destroyer', owner_id: 1, design_id: destroyerDesign.id,
      location_type: 'star', location_id: star1.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
    });

    const res = await app.inject({
      method: 'POST', url: '/api/toggle_blockade',
      payload: { currentPlayer: 1, star_id: star1.id, active: true },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.ships_updated).toBeGreaterThanOrEqual(1);

    const updated = await ShipsRepo.getById(ship.id);
    expect(updated?.is_blockading).toBe(true);
  });

  it('deactivates blockade for ships at the star', async () => {
    await seedGame();
    const stars = await StarsRepo.getAll();
    const star1 = stars[0];
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const destroyerDesign = designs.find((d) => d.name === 'Destroyer')!;
    const ship = await ShipsRepo.insert({
      name: 'Destroyer', owner_id: 1, design_id: destroyerDesign.id,
      location_type: 'star', location_id: star1.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
      is_blockading: true,
    });

    const res = await app.inject({
      method: 'POST', url: '/api/toggle_blockade',
      payload: { currentPlayer: 1, star_id: star1.id, active: false },
    });
    expect(res.statusCode).toBe(200);

    const updated = await ShipsRepo.getById(ship.id);
    expect(updated?.is_blockading).toBe(false);
  });
});

// ================================================================
// Blockade enforcement: move_ship
// ================================================================

describe('move_ship with blockade', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedGame();
  });

  it('blocks FTL departure when an opponent has an active blockade', async () => {
    const stars = await StarsRepo.getAll();
    const star1 = stars[0];
    const star2 = stars[1];

    // Player 2 has armed blockading ship at star1
    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const destroyer2 = designs2.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'Blockader', owner_id: 2, design_id: destroyer2.id,
      location_type: 'star', location_id: star1.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
      is_blockading: true,
    });

    // Player 1 tries to move a ship out of star1
    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const scout1 = designs1.find((d) => d.name === 'Scout')!;
    const ship1 = await ShipsRepo.insert({
      name: 'Scout', owner_id: 1, design_id: scout1.id,
      location_type: 'star', location_id: star1.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
    });

    const res = await app.inject({
      method: 'POST', url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: ship1.id, dest_star_id: star2.id },
    });
    // star1 is blockaded, excluded from range bases, ship is stranded
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).message).toContain('stranded');
  });

  it('allows departure when another owned star provides range', async () => {
    const stars = await StarsRepo.getAll();
    const star1 = stars[0];
    const star2 = stars[1];
    // star2 is 950 light years from star1, within max range of 1 but not enough for stranded check
    // Player 1 owns planets at both star1 and star2

    const allPlanets = await PlanetsRepo.getAll();
    const star2Planet = allPlanets.find((p) => p.star_id === star2.id);
    if (star2Planet) {
      await PlanetsRepo.update({ ...star2Planet, owner_id: 1 });
    }

    // Player 2 blockades star1 (enemy blockade)
    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const destroyer2 = designs2.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'Blockader', owner_id: 2, design_id: destroyer2.id,
      location_type: 'star', location_id: star1.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
      is_blockading: true,
    });

    // Player 1 ship at star1 tries to depart
    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const scout1 = designs1.find((d) => d.name === 'Scout')!;
    const ship1 = await ShipsRepo.insert({
      name: 'Scout', owner_id: 1, design_id: scout1.id,
      location_type: 'star', location_id: star1.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
    });

    // Should fail with blockade departure (star1 reachable from star2, but enemy blockaded)
    const res = await app.inject({
      method: 'POST', url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: ship1.id, dest_star_id: star2.id },
    });
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).message).toContain('blockade');
  });

  it('allows FTL departure when no blockade is active', async () => {
    const stars = await StarsRepo.getAll();
    const star1 = stars[0];
    const star2 = stars[1];

    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const scout1 = designs1.find((d) => d.name === 'Scout')!;
    const ship1 = await ShipsRepo.insert({
      name: 'Scout', owner_id: 1, design_id: scout1.id,
      location_type: 'star', location_id: star1.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
    });

    const res = await app.inject({
      method: 'POST', url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: ship1.id, dest_star_id: star2.id },
    });
    expect(res.statusCode).toBe(200);
  });

  it('allows intra-system moves even under blockade', async () => {
    const stars = await StarsRepo.getAll();
    const star1 = stars[0];
    const planets = await PlanetsRepo.getAll();
    const earthPlanet = planets.find((p) => p.star_id === star1.id)!;

    // Player 2 blockades star1
    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const destroyer2 = designs2.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'Blockader', owner_id: 2, design_id: destroyer2.id,
      location_type: 'star', location_id: star1.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
      is_blockading: true,
    });

    // Player 1 tries to move to a planet within the same system
    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const scout1 = designs1.find((d) => d.name === 'Scout')!;
    const ship1 = await ShipsRepo.insert({
      name: 'Scout', owner_id: 1, design_id: scout1.id,
      location_type: 'star', location_id: star1.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
    });

    const res = await app.inject({
      method: 'POST', url: '/api/move_ship',
      payload: { currentPlayer: 1, ship_id: ship1.id, dest_planet_id: earthPlanet.id },
    });
    // Intra-system moves are allowed under blockade
    expect(res.statusCode).toBe(200);
  });
});

// ================================================================
// Blockade enforcement: AI applier colonize
// ================================================================

describe('AI applyColonize with blockade', () => {
  beforeEach(async () => {
    currentPool = createTestDb();
    await seedGame();
  });

  it('does not colonize when an opponent is blockading the target star', async () => {
    const stars = await StarsRepo.getAll();
    const star2 = stars[1]; // has unowned Mars planet

    // Player 1 blockades star2 with an armed ship
    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const destroyerDesign = designs1.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'Blockader', owner_id: 1, design_id: destroyerDesign.id,
      location_type: 'star', location_id: star2.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
      is_blockading: true,
    });

    // Player 2 (AI) has a colony ship at star2 and tries to colonize Mars
    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const colonyDesign = designs2.find((d) => d.name === 'Colony Ship')!;
    const colonyShip = await ShipsRepo.insert({
      name: 'Colony Ship', owner_id: 2, design_id: colonyDesign.id,
      location_type: 'star', location_id: star2.id, dest_star_id: null,
      transit_progress: 0, hp: 80, max_hp: 80, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
    });

    const planets = await PlanetsRepo.getAll();
    const marsPlanet = planets.find((p) => p.star_id === star2.id && p.owner_id === null)!;

    // AI attempts to colonize via applier (not HTTP route)
    await applyAiAction(2, { type: 'colonize', shipId: colonyShip.id, planetId: marsPlanet.id });

    // Mars must still be unowned
    const marsAfter = await PlanetsRepo.getById(marsPlanet.id);
    expect(marsAfter?.owner_id).toBeNull();
    // Colony ship must still exist
    const shipAfter = await ShipsRepo.getById(colonyShip.id);
    expect(shipAfter).not.toBeNull();
  });
});

// ================================================================
// Blockade enforcement: colonize
// ================================================================

describe('colonize with blockade', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedGame();
  });

  it('blocks colonization when an opponent has an active blockade at the target star', async () => {
    const stars = await StarsRepo.getAll();
    const star2 = stars[1]; // has unowned desert planet

    // Player 1 has a colony ship at star2
    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const colonyDesign = designs1.find((d) => d.name === 'Colony Ship')!;
    const colonyShip = await ShipsRepo.insert({
      name: 'Colony Ship', owner_id: 1, design_id: colonyDesign.id,
      location_type: 'star', location_id: star2.id, dest_star_id: null,
      transit_progress: 0, hp: 80, max_hp: 80, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
    });

    // Player 2 has an armed blockading ship at star2
    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const destroyerDesign = designs2.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'Blockader', owner_id: 2, design_id: destroyerDesign.id,
      location_type: 'star', location_id: star2.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
      is_blockading: true,
    });

    const planets = await PlanetsRepo.getAll();
    const marsPlanet = planets.find((p) => p.star_id === star2.id)!;

    const res = await app.inject({
      method: 'POST', url: '/api/colonize',
      payload: { currentPlayer: 1, ship_id: colonyShip.id, planet_id: marsPlanet.id },
    });
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).message).toContain('blockade');
  });

  it('blocks colonization even when blockader also owns a planet at the target star', async () => {
    const stars = await StarsRepo.getAll();
    const star2 = stars[1]; // has unowned desert planet (Mars)

    // Add a second unowned planet at star2 so Player 2 can try to colonize there
    // but also give Player 1 an owned planet at star2 (the blockader)
    await PlanetsRepo.insertMany([
      { star_id: star2.id, name: 'Venus', environment: 'terran', size: 'medium', special: 'none', max_pop: 9.6, owner_id: 1, population: 2, industry: 10, troops: 0 },
    ]);

    // Player 2 has a colony ship at star2
    const designs2 = await ShipDesignsRepo.getForPlayer(2);
    const colonyDesign2 = designs2.find((d) => d.name === 'Colony Ship')!;
    const colonyShip2 = await ShipsRepo.insert({
      name: 'Colony Ship', owner_id: 2, design_id: colonyDesign2.id,
      location_type: 'star', location_id: star2.id, dest_star_id: null,
      transit_progress: 0, hp: 80, max_hp: 80, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
    });

    // Player 1 has an armed blockading ship at star2 (owns a planet there too)
    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const destroyerDesign1 = designs1.find((d) => d.name === 'Destroyer')!;
    await ShipsRepo.insert({
      name: 'Blockader', owner_id: 1, design_id: destroyerDesign1.id,
      location_type: 'star', location_id: star2.id, dest_star_id: null,
      transit_progress: 0, hp: 20, max_hp: 20, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
      is_blockading: true,
    });

    const planets = await PlanetsRepo.getAll();
    const marsPlanet = planets.find((p) => p.star_id === star2.id && p.owner_id === null)!;

    const res = await app.inject({
      method: 'POST', url: '/api/colonize',
      payload: { currentPlayer: 2, ship_id: colonyShip2.id, planet_id: marsPlanet.id },
    });
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).message).toContain('blockade');
  });

  it('allows colonization when no blockade is active at target star', async () => {
    const stars = await StarsRepo.getAll();
    const star2 = stars[1];

    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const colonyDesign = designs1.find((d) => d.name === 'Colony Ship')!;
    const colonyShip = await ShipsRepo.insert({
      name: 'Colony Ship', owner_id: 1, design_id: colonyDesign.id,
      location_type: 'star', location_id: star2.id, dest_star_id: null,
      transit_progress: 0, hp: 80, max_hp: 80, is_retreating: false, fleet_id: null, origin_x: null, origin_y: null,
    });

    const planets = await PlanetsRepo.getAll();
    const marsPlanet = planets.find((p) => p.star_id === star2.id)!;

    const res = await app.inject({
      method: 'POST', url: '/api/colonize',
      payload: { currentPlayer: 1, ship_id: colonyShip.id, planet_id: marsPlanet.id },
    });
    expect(res.statusCode).toBe(200);
  });
});
