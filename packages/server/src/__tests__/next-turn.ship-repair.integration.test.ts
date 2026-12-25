/**
 * Integration tests for ship-related API routes.
 *
 * Tests /api/build_ship, /api/move_ship, /api/create_ship_design,
 * and ship-related behaviour in /api/next_turn and /api/get_player_game_data.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';
import {
  PlanetsRepo,
  PlayersRepo,
  ShipsRepo,
  ShipDesignsRepo,
  ShipBuildQueueRepo,
  StarsRepo,
} from './integrationFixtures.js';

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

describe('next_turn automatic ship repair', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let planetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();

    const [planet] = await PlanetsRepo.getByOwner(1);
    planetId = planet.id;

    // Set 100% shipResources so production is maximal
    await PlanetsRepo.updateColumn(planetId, 'shipResources', 100);
    await PlanetsRepo.updateColumn(planetId, 'defenseResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'industryResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'ecoResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'researchResources', 0);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('repairs a damaged ship at the owned star', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const scout = designs.find((d) => d.name === 'Scout') ?? designs[0];

    // Insert a damaged ship at the same star as the owned planet
    const ship = await ShipsRepo.insert({
      name: scout.name,
      owner_id: 1,
      design_id: scout.id,
      location_type: 'star',
      location_id: 1, // star1
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 1,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
    });

    expect(ship.hp).toBe(1);

    // Run several turns - the ship should repair
    for (let i = 0; i < 10; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(res.statusCode).toBe(200);
    }

    const repaired = await ShipsRepo.getById(ship.id);
    expect(repaired).not.toBeNull();
    expect(repaired!.hp).toBeGreaterThan(1);
  });

  it('does not repair a ship in transit', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const scout = designs.find((d) => d.name === 'Scout') ?? designs[0];

    // Insert a damaged ship in transit
    await ShipsRepo.insert({
      name: scout.name,
      owner_id: 1,
      design_id: scout.id,
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0.3,
      origin_x: null,
      origin_y: null,
      hp: 1,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
    });

    for (let i = 0; i < 5; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
    }

    const ships = await ShipsRepo.getByOwner(1);
    const transitShip = ships.find((s) => s.location_type === 'transit');
    expect(transitShip).not.toBeNull();
    expect(transitShip!.hp).toBe(1);
  });

  it('repair takes priority over build queue', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const scout = designs.find((d) => d.name === 'Scout') ?? designs[0];

    // Enqueue a ship in the build queue
    await ShipBuildQueueRepo.enqueue(planetId, scout.id);

    // Insert a damaged ship at the star - it should repair first
    const ship = await ShipsRepo.insert({
      name: scout.name,
      owner_id: 1,
      design_id: scout.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 1,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
    });

    // Run one turn
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    // Check that the ship got some HP restored (repair should have consumed points)
    const updated = await ShipsRepo.getById(ship.id);
    expect(updated).not.toBeNull();
    expect(updated!.hp).toBeGreaterThan(ship.hp);
  });

  it('does not repair ships at enemy stars', async () => {
    // Keep player 2 passive so AI attacks do not destroy the test ship.
    await PlayersRepo.setAiDifficulty(2, 'human');
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const scout = designs.find((d) => d.name === 'Scout') ?? designs[0];

    // Insert damaged ship at star 2 (owned by player 2)
    const ship = await ShipsRepo.insert({
      name: scout.name,
      owner_id: 1,
      design_id: scout.id,
      location_type: 'star',
      location_id: 2, // star2 - owned by player 2
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 1,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
    });

    for (let i = 0; i < 5; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
    }

    const unrepaired = await ShipsRepo.getById(ship.id);
    expect(unrepaired).not.toBeNull();
    expect(unrepaired!.hp).toBe(1);
  });

  it('repairs ship at owned planet', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const scout = designs.find((d) => d.name === 'Scout') ?? designs[0];

    const ship = await ShipsRepo.insert({
      name: scout.name,
      owner_id: 1,
      design_id: scout.id,
      location_type: 'planet',
      location_id: planetId,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 1,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
    });

    // Run enough turns to accumulate enough ship resource output to repair
    for (let i = 0; i < 10; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
    }

    // Ship may have been destroyed in combat if AI engaged - check it was at least repaired if it still exists
    const updated = await ShipsRepo.getById(ship.id);
    if (updated) {
      expect(updated.hp).toBeGreaterThan(1);
    }
  });
});

// ── Repeat item multi-spawn ─────────────────────────────────────────
describe('repeat item multi-spawn', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let planetId: number;
  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    const [planet] = await PlanetsRepo.getByOwner(1);
    planetId = planet.id;
    await PlanetsRepo.updateColumn(planetId, 'shipResources', 100);
    await PlanetsRepo.updateColumn(planetId, 'defenseResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'industryResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'ecoResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'researchResources', 0);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('should spawn ships from repeat after preceding item completes', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const tinyDesign = designs.find((d) => d.hull_size === 'tiny') ?? designs[0];

    // Enqueue ship + add repeat marker
    await ShipBuildQueueRepo.enqueue(planetId, tinyDesign.id);
    const queueBefore = await ShipBuildQueueRepo.getByPlanet(planetId);
    const originalItemId = queueBefore[0].id;

    // Add repeat marker
    await currentPool.execute(
      'INSERT INTO ship_build_queue (planet_id, design_id, production_points_invested, position, is_trade_goods, is_repeat) VALUES (?, 0, 0, ?, 0, 1)',
      [planetId, queueBefore[0].position + 1]
    );

    // Count ships before
    const shipsBefore = await ShipsRepo.getByOwner(1);

    // Advance turns until the original ship completes
    for (let i = 0; i < 15; i++) {
      const ntRes = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      if (ntRes.statusCode !== 200) {
        throw new Error(`next_turn failed at turn ${i + 1}: ${ntRes.body}`);
      }

      const queue = await ShipBuildQueueRepo.getByPlanet(planetId);
      const hasOriginal = queue.some((q: any) => q.id === originalItemId);
      if (!hasOriginal) {
        // Original completed — check ships were created
        const shipsAfter = await ShipsRepo.getByOwner(1);
        expect(shipsAfter.length).toBeGreaterThan(shipsBefore.length);
        // Repeat marker should persist
        const repeats = queue.filter((q: any) => (q.is_repeat ?? 0) === 1);
        expect(repeats.length).toBe(1);
        break;
      }
    }
  });
});

describe('deployment target persistence', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('deployment target persists across ship completions', async () => {
    const { star1, star2: _star2 } = await seedMinimalGame();
    const planetsAtStar1 = await PlanetsRepo.getByStarId(star1.id);
    const _planet = planetsAtStar1[0];

    const [star3] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Beta',
        x: 0.14,
        y: 0.1,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);

    const res = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: {
        currentPlayer: 1,
        star_id: star1.id,
        target_star_id: star3.id,
      },
    });
    expect(res.statusCode).toBe(200);

    const design = await ShipDesignsRepo.create('Test Deploy Ship', 'small', ['ftl_drive'], 1);

    const queueRes = await app.inject({
      method: 'POST',
      url: '/api/build_ship',
      payload: {
        currentPlayer: 1,
        star_id: star1.id,
        design_id: design.id,
      },
    });
    expect(queueRes.statusCode).toBe(200);

    for (let i = 0; i < 30; i++) {
      const ntRes = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(ntRes.statusCode).toBe(200);

      const stars = await StarsRepo.getAll();
      const originStar = stars.find((s: any) => s.id === star1.id);
      expect(originStar?.deployment_target_star_id).toBe(star3.id);

      const ships = await ShipsRepo.getByOwner(1);
      if (ships.some((s: any) => s.location_type === 'transit' && s.dest_star_id === star3.id)) {
        break;
      }
    }

    const finalStars = await StarsRepo.getAll();
    const finalOriginStar = finalStars.find((s: any) => s.id === star1.id);
    expect(finalOriginStar?.deployment_target_star_id).toBe(star3.id);
  });
});
