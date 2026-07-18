import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp } from './integrationFixtures.js';
import {
  PlanetsRepo,
  PlayersRepo,
  ShipsRepo,
  ShipDesignsRepo,
  ShipBuildQueueRepo,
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
// POST /api/colonize
// ================================================================

describe('POST /api/colonize', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let colonyShipId: number;
  let unownedPlanetId: number;
  let starId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await PlayersRepo.createPlayers(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);
    const [star] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Sol',
        x: 0.1,
        y: 0.1,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    starId = star.id;
    // Planet owned by player 1 (homeworld) and an uncolonized planet
    await PlanetsRepo.insertMany([
      {
        star_id: star.id,
        name: 'Earth',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 50,
        troops: 0,
      },
      {
        star_id: star.id,
        name: 'Desert',
        environment: 'desert',
        size: 'small',
        special: 'none',
        max_pop: 2.4,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
    ]);
    const planets = await PlanetsRepo.getByStarId(star.id);
    const unowned = planets.find((p) => p.owner_id === null)!;
    unownedPlanetId = unowned.id;

    const designs = await ShipDesignsRepo.getForPlayer(1);
    const colonyDesign = designs.find((d) => d.name === 'Colony Ship')!;
    const ship = await ShipsRepo.insert({
      name: 'Colony Ship',
      owner_id: 1,
      design_id: colonyDesign.id,
      location_type: 'star',
      location_id: star.id,
      dest_star_id: null,
      transit_progress: 0,
      hp: 40,
      max_hp: 40,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    colonyShipId = ship.id;
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('colonizes an unowned planet and destroys the colony ship', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/colonize',
      payload: { currentPlayer: 1, ship_id: colonyShipId, planet_id: unownedPlanetId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().message).toMatch(/colonized/i);

    const planet = await PlanetsRepo.getById(unownedPlanetId);
    expect(planet?.owner_id).toBe(1);
    expect(planet?.population).toBeGreaterThan(0);

    const ship = await ShipsRepo.getById(colonyShipId);
    expect(ship).toBeNull();
  });

  it('rejects if planet is already owned', async () => {
    // Colonize once
    await app.inject({
      method: 'POST',
      url: '/api/colonize',
      payload: { currentPlayer: 1, ship_id: colonyShipId, planet_id: unownedPlanetId },
    });
    // Insert a second colony ship to try again
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const colonyDesign = designs.find((d) => d.name === 'Colony Ship')!;
    const ship2 = await ShipsRepo.insert({
      name: 'Colony Ship 2',
      owner_id: 1,
      design_id: colonyDesign.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 40,
      max_hp: 40,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/colonize',
      payload: { currentPlayer: 1, ship_id: ship2.id, planet_id: unownedPlanetId },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects if ship has no colony base', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const scoutDesign = designs.find((d) => d.name === 'Scout')!;
    const scout = await ShipsRepo.insert({
      name: 'Scout',
      owner_id: 1,
      design_id: scoutDesign.id,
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
    const res = await app.inject({
      method: 'POST',
      url: '/api/colonize',
      payload: { currentPlayer: 1, ship_id: scout.id, planet_id: unownedPlanetId },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects if ship belongs to another player', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/colonize',
      payload: { currentPlayer: 2, ship_id: colonyShipId, planet_id: unownedPlanetId },
    });
    expect(res.statusCode).toBe(403);
  });

  it('rejects if planet environment is not colonizable', async () => {
    // Insert a toxic planet which is not in the default colonizable list
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Toxic World',
        environment: 'toxic',
        size: 'small',
        special: 'none',
        max_pop: 2.4,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
    ]);
    const planets = await PlanetsRepo.getByStarId(starId);
    const toxicPlanet = planets.find((p) => p.environment === 'toxic')!;

    const res = await app.inject({
      method: 'POST',
      url: '/api/colonize',
      payload: { currentPlayer: 1, ship_id: colonyShipId, planet_id: toxicPlanet.id },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/toxic/i);
  });
});

// ================================================================
// POST /api/land_colonists
// ================================================================

describe('POST /api/land_colonists', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let planetId: number;
  let colonyPodShipId: number;
  let colonyPodDesignId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await PlayersRepo.createPlayers(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);
    const [star] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Sol',
        x: 0.1,
        y: 0.1,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    starId = star.id;
    await PlanetsRepo.insertMany([
      {
        star_id: star.id,
        name: 'Earth',
        environment: 'terran',
        size: 'large',
        special: 'none',
        max_pop: 12,
        owner_id: 1,
        population: 2,
        industry: 50,
        troops: 0,
      },
    ]);
    const [planet] = await PlanetsRepo.getByStarId(star.id);
    planetId = planet.id;

    // Create a colony pod design (tiny hull, colony_pod component)
    const design = await ShipDesignsRepo.create('Colony Pod', 'tiny', ['colony_pod'], 1);
    colonyPodDesignId = design.id;

    // Spawn a colony pod ship at the star
    const ship = await ShipsRepo.insert({
      name: 'Colony Pod 1',
      owner_id: 1,
      design_id: colonyPodDesignId,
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
    colonyPodShipId = ship.id;
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('lands colonists successfully and deletes the pod ship', async () => {
    const planetBefore = await PlanetsRepo.getById(planetId);
    const popBefore = planetBefore!.population ?? 0;

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_colonists',
      payload: { currentPlayer: 1, planet_id: planetId, ship_ids: [colonyPodShipId] },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toMatch(/landed/i);
    expect(body.pop_added).toBeCloseTo(0.1, 5);

    // Planet population increased
    const planet = await PlanetsRepo.getById(planetId);
    expect(planet?.population).toBeCloseTo(popBefore + 0.1, 5);

    // Ship was consumed
    const ship = await ShipsRepo.getById(colonyPodShipId);
    expect(ship).toBeNull();
  });

  it('rejects when planet belongs to another player', async () => {
    // Create a planet owned by player 2
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Mars',
        environment: 'barren',
        size: 'small',
        special: 'none',
        max_pop: 3,
        owner_id: 2,
        population: 1,
        industry: 10,
        troops: 0,
      },
    ]);
    const p2Planets = await PlanetsRepo.getByOwner(2);
    const p2PlanetId = p2Planets[0].id;

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_colonists',
      payload: { currentPlayer: 1, planet_id: p2PlanetId, ship_ids: [colonyPodShipId] },
    });
    expect(res.statusCode).toBe(403);
  });

  it('rejects when ship is in FTL transit', async () => {
    const [star2] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Beta',
        x: 0.5,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const transitShip = await ShipsRepo.insert({
      name: 'Transit Pod',
      owner_id: 1,
      design_id: colonyPodDesignId,
      location_type: 'transit',
      location_id: starId,
      dest_star_id: star2.id,
      transit_progress: 0.3,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_colonists',
      payload: { currentPlayer: 1, planet_id: planetId, ship_ids: [transitShip.id] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/transit/i);
  });

  it('clamps population to effectiveMaxPop when landing would exceed it', async () => {
    // Set planet population close to max (pollution=0, so effectiveMaxPop = max_pop = 12)
    const planet = await PlanetsRepo.getById(planetId);
    await PlanetsRepo.update({ ...planet!, population: 11.95 });

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_colonists',
      payload: { currentPlayer: 1, planet_id: planetId, ship_ids: [colonyPodShipId] },
    });
    expect(res.statusCode).toBe(200);

    const updated = await PlanetsRepo.getById(planetId);
    // Population should be clamped to 12, not 12.05
    expect(updated?.population).toBeCloseTo(12, 5);
    const body = res.json();
    expect(body.pop_added).toBeCloseTo(0.05, 4);
  });

  it('rejects when ship has no colony pods', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const scoutDesign = designs.find((d) => d.name === 'Scout')!;
    const scout = await ShipsRepo.insert({
      name: 'Scout',
      owner_id: 1,
      design_id: scoutDesign.id,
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

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_colonists',
      payload: { currentPlayer: 1, planet_id: planetId, ship_ids: [scout.id] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/colony pods/i);
  });
});
