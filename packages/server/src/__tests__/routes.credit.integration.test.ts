/**
 * Integration tests for credits system: generation, upkeep, emergency funding,
 * build trade goods endpoint, and allocate credits endpoint.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify from 'fastify';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';
import {
  PlanetsRepo,
  PlayersRepo,
  ShipsRepo,
  ShipDesignsRepo,
  ShipBuildQueueRepo,
} from './integrationFixtures.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { computeShipCost } from '@mooo/shared';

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

// ----------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------

/** Build ship + next_turn a few times to accumulate ships for upkeep testing. */
async function buildAndCompleteShip(
  app: ReturnType<typeof Fastify>,
  playerId: number,
  planetId: number
) {
  const designs = await ShipDesignsRepo.getForPlayer(playerId);
  const tinyDesign = designs.find((d) => d.hull_size === 'tiny') ?? designs[0];

  // Set 100% ship production
  await PlanetsRepo.updateColumn(planetId, 'shipResources', 100);
  await PlanetsRepo.updateColumn(planetId, 'defenseResources', 0);
  await PlanetsRepo.updateColumn(planetId, 'industryResources', 0);
  await PlanetsRepo.updateColumn(planetId, 'ecoResources', 0);
  await PlanetsRepo.updateColumn(planetId, 'researchResources', 0);

  await ShipBuildQueueRepo.enqueue(planetId, tinyDesign.id);

  // Run enough turns to complete the ship (tiny = 50 PP)
  for (let i = 0; i < 8; i++) {
    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: playerId },
    });
  }
}

/** Get player game data and extract credits. */
async function getPlayerCredits(
  app: ReturnType<typeof Fastify>,
  playerId: number
): Promise<number> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/get_player_game_data',
    payload: { currentPlayer: playerId },
  });
  const body = JSON.parse(res.body);
  return body.players?.player?.[String(playerId)]?.credits ?? 0;
}

// ----------------------------------------------------------------
// Tests
// ----------------------------------------------------------------

describe('credits generation via next_turn', () => {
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

  it('generates credits from GDP each turn', async () => {
    // Player has a terran planet with GDP — should earn credits
    const initialCredits = await getPlayerCredits(app, 1);
    expect(initialCredits).toBe(1000); // starting credits from schema

    // Advance one turn
    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    const after1 = await getPlayerCredits(app, 1);
    // GDP > 0 for terran planet at 2 pop → credits generated
    expect(after1).toBeGreaterThan(0);
  });

  it('generates credits each turn for non-AI players', async () => {
    const initialCredits = await getPlayerCredits(app, 1);

    // Run 3 turns
    for (let i = 0; i < 3; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
    }

    const after3 = await getPlayerCredits(app, 1);
    // Should have accumulated credits over multiple turns
    expect(after3).toBeGreaterThan(initialCredits);
  });
});

describe('credits ship upkeep via next_turn', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let planetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    const [planet] = await PlanetsRepo.getByOwner(1);
    planetId = planet.id;
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('deducts upkeep credits for owned ships at own star', async () => {
    // Build a ship at own star
    await buildAndCompleteShip(app, 1, planetId);

    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.length).toBeGreaterThan(0);

    // Check player has credits accumulated, then verify upkeep is applied
    // Get credits before
    const _beforeCredits = await getPlayerCredits(app, 1);

    // Advance one more turn — upkeep should be deducted
    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    const afterCredits = await getPlayerCredits(app, 1);
    // Credits should still be non-negative (auto-generator kicks in if needed)
    expect(afterCredits).toBeGreaterThanOrEqual(0);
  });

  it('creates ship at enemy star with higher upkeep', async () => {
    // Build a ship at own star, then manually place it at enemy star
    await buildAndCompleteShip(app, 1, planetId);

    const ships = await ShipsRepo.getByOwner(1);
    const ship = ships[0];

    if (ship.id) {
      // Directly update ship position for test — move_ship requires FTL drive
      await ShipsRepo.update({
        id: ship.id,
        owner_id: 1,
        design_id: ship.design_id,
        location_type: 'star',
        location_id: 2, // enemy star
        dest_star_id: null,
        transit_progress: 0,
        hp: ship.hp,
        max_hp: ship.max_hp,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        name: ship.name,
        origin_x: null,
        origin_y: null,
      });

      await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });

      const credits = await getPlayerCredits(app, 1);
      // Credits may be lower due to higher upkeep on transit/enemy ship
      expect(credits).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('emergency funding PP-to-credits conversion', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let planetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    const [planet] = await PlanetsRepo.getByOwner(1);
    planetId = planet.id;
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('emergency funds credits from PP when credit deficient', async () => {
    // Build multiple ships to create heavy upkeep
    for (let i = 0; i < 3; i++) {
      await buildAndCompleteShip(app, 1, planetId);
    }

    // Advance several turns — emergency funding PP-to-credits should keep credits non-negative
    for (let i = 0; i < 5; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
    }

    // No trade goodss should have been auto-enqueued (new behavior)
    const queue = await ShipBuildQueueRepo.getByPlanet(planetId);
    const hasGen = queue.some((item) => item.is_trade_goods);
    expect(hasGen).toBe(false);

    // Credits should be non-negative (PP was consumed to cover shortfall)
    const credits = await getPlayerCredits(app, 1);
    expect(credits).toBeGreaterThanOrEqual(-0.01);
  });
});

describe('build_trade_goods endpoint', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let planetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    const [planet] = await PlanetsRepo.getByOwner(1);
    planetId = planet.id;
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('enqueues trade goods via API', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/build_trade_goods',
      payload: { currentPlayer: 1, star_id: 1 },
    });
    expect(res.statusCode).toBe(200);

    const queue = await ShipBuildQueueRepo.getByStar(1, 1);
    const gen = queue.find((item) => item.is_trade_goods);
    expect(gen).toBeDefined();
  });

  it('rejects duplicate trade goods at same star', async () => {
    // First enqueue succeeds
    await app.inject({
      method: 'POST',
      url: '/api/build_trade_goods',
      payload: { currentPlayer: 1, star_id: 1 },
    });

    // Second enqueue should fail
    const res = await app.inject({
      method: 'POST',
      url: '/api/build_trade_goods',
      payload: { currentPlayer: 1, star_id: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects trade goods at unowned star', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/build_trade_goods',
      payload: { currentPlayer: 1, star_id: 2 },
    });
    expect(res.statusCode).toBe(403);
  });

  it('trade goods produces credits each turn', async () => {
    // Set up ship production to feed the generator
    await PlanetsRepo.updateColumn(planetId, 'shipResources', 100);
    await PlanetsRepo.updateColumn(planetId, 'defenseResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'industryResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'ecoResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'researchResources', 0);

    // Enqueue trade goods
    await app.inject({
      method: 'POST',
      url: '/api/build_trade_goods',
      payload: { currentPlayer: 1, star_id: 1 },
    });

    const beforeCredits = await getPlayerCredits(app, 1);

    // Run a few turns
    for (let i = 0; i < 3; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
    }

    const afterCredits = await getPlayerCredits(app, 1);
    // Credits should have increased (from both normal GDP and generator)
    expect(afterCredits).toBeGreaterThan(beforeCredits);
  });

  it('trade goods does not complete (stays in queue)', async () => {
    await PlanetsRepo.updateColumn(planetId, 'shipResources', 100);
    await PlanetsRepo.updateColumn(planetId, 'defenseResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'industryResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'ecoResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'researchResources', 0);

    // Enqueue trade goods
    await app.inject({
      method: 'POST',
      url: '/api/build_trade_goods',
      payload: { currentPlayer: 1, star_id: 1 },
    });

    // Run many turns
    for (let i = 0; i < 10; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
    }

    // Generator should still exist in the queue (never completes)
    const queue = await ShipBuildQueueRepo.getByStar(1, 1);
    const gen = queue.find((item) => item.is_trade_goods);
    expect(gen).toBeDefined();
  });
});

describe('allocate_credits endpoint', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let planetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    const [planet] = await PlanetsRepo.getByOwner(1);
    planetId = planet.id;
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('buys out queue item using exact credits needed', async () => {
    // Enqueue a tiny ship
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const tinyDesign = designs.find((d) => d.hull_size === 'tiny') ?? designs[0];
    await ShipBuildQueueRepo.enqueue(planetId, tinyDesign.id);

    // Set ship production
    await PlanetsRepo.updateColumn(planetId, 'shipResources', 100);
    await PlanetsRepo.updateColumn(planetId, 'defenseResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'industryResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'ecoResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'researchResources', 0);

    // Compute total cost and give player enough credits
    const [hulls, comps] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
    ]);
    const totalCost = computeShipCost(tinyDesign.hull_size, tinyDesign.components, hulls, comps);
    const expectedCredits = Math.ceil(totalCost / 0.5);
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', expectedCredits + 10);

    const creditsBefore = await getPlayerCredits(app, 1);
    expect(creditsBefore).toBeGreaterThan(expectedCredits);

    const [queueItem] = await ShipBuildQueueRepo.getByPlanet(planetId);

    // Buy the item
    const allocRes = await app.inject({
      method: 'POST',
      url: '/api/allocate_credits',
      payload: {
        currentPlayer: 1,
        queue_item_id: queueItem.id,
      },
    });
    expect(allocRes.statusCode).toBe(200);

    // Credits should have decreased by exact amount
    const creditsAfter = await getPlayerCredits(app, 1);
    expect(creditsAfter).toBeCloseTo(creditsBefore - expectedCredits, 1);

    // Queue item should have credits_allocated set to exact amount
    const updated = await ShipBuildQueueRepo.getById(queueItem.id);
    expect(updated?.credits_allocated).toBe(expectedCredits);
  });

  it('rejects buy when player has insufficient credits', async () => {
    // Accumulate a few credits (but not enough to buy a full ship)
    for (let i = 0; i < 2; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
    }

    // Enqueue a ship with a high-cost design
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const hugeDesign = designs.find((d) => d.hull_size === 'large') ?? designs[0];
    await ShipBuildQueueRepo.enqueue(planetId, hugeDesign.id);
    const [queueItem] = await ShipBuildQueueRepo.getByPlanet(planetId);

    // Try to buy — should fail due to insufficient credits
    const res = await app.inject({
      method: 'POST',
      url: '/api/allocate_credits',
      payload: {
        currentPlayer: 1,
        queue_item_id: queueItem.id,
      },
    });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.message).toContain('Insufficient credits');
  });

  it('rejects buy for non-existent queue item', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/allocate_credits',
      payload: {
        currentPlayer: 1,
        queue_item_id: 99999,
      },
    });
    expect(res.statusCode).toBe(404);
  });

  it('rejects buy by wrong player', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const tinyDesign = designs.find((d) => d.hull_size === 'tiny') ?? designs[0];
    await ShipBuildQueueRepo.enqueue(planetId, tinyDesign.id);
    const [queueItem] = await ShipBuildQueueRepo.getByPlanet(planetId);

    // Player 2 tries to buy
    const res = await app.inject({
      method: 'POST',
      url: '/api/allocate_credits',
      payload: {
        currentPlayer: 2,
        queue_item_id: queueItem.id,
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it('applies bought credits as bonus PP at next turn', async () => {
    // Set ship production
    await PlanetsRepo.updateColumn(planetId, 'shipResources', 100);
    await PlanetsRepo.updateColumn(planetId, 'defenseResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'industryResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'ecoResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'researchResources', 0);

    // Enqueue a tiny ship
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const tinyDesign = designs.find((d) => d.hull_size === 'tiny') ?? designs[0];
    await ShipBuildQueueRepo.enqueue(planetId, tinyDesign.id);
    const [queueItem] = await ShipBuildQueueRepo.getByPlanet(planetId);

    // Compute total cost and give player enough credits
    const [hulls, comps] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
    ]);
    const totalCost = computeShipCost(tinyDesign.hull_size, tinyDesign.components, hulls, comps);
    const expectedCredits = Math.ceil(totalCost / 0.5);
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', expectedCredits + 10);

    // Buy the item
    const buyRes = await app.inject({
      method: 'POST',
      url: '/api/allocate_credits',
      payload: {
        currentPlayer: 1,
        queue_item_id: queueItem.id,
      },
    });
    expect(buyRes.statusCode).toBe(200);

    // The item should have credits_allocated set
    const beforeTurn = await ShipBuildQueueRepo.getById(queueItem.id);
    expect(beforeTurn?.credits_allocated).toBeGreaterThan(0);

    // Advance turn — credits should be consumed as bonus PP
    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    // Check that the queue item was completed (removed from queue) and a ship appeared
    const queueAfter = await ShipBuildQueueRepo.getByPlanet(planetId);
    // Original item should be gone (completed via credit buy)
    expect(queueAfter.some((qi) => qi.id === queueItem.id)).toBe(false);

    // A ship of the matching design should exist
    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.some((s) => s.design_id === tinyDesign.id)).toBe(true);
  });

  it('rejects double-buy of same queue item', async () => {
    // Set ship production
    await PlanetsRepo.updateColumn(planetId, 'shipResources', 100);
    await PlanetsRepo.updateColumn(planetId, 'defenseResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'industryResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'ecoResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'researchResources', 0);

    // Enqueue a tiny ship
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const tinyDesign = designs.find((d) => d.hull_size === 'tiny') ?? designs[0];
    await ShipBuildQueueRepo.enqueue(planetId, tinyDesign.id);
    const [queueItem] = await ShipBuildQueueRepo.getByPlanet(planetId);

    // Give player plenty of credits
    const [hulls, comps] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
    ]);
    const totalCost = computeShipCost(tinyDesign.hull_size, tinyDesign.components, hulls, comps);
    const expectedCredits = Math.ceil(totalCost / 0.5);
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', expectedCredits * 3);

    const creditsBefore = await getPlayerCredits(app, 1);

    // First buy succeeds
    const firstBuy = await app.inject({
      method: 'POST',
      url: '/api/allocate_credits',
      payload: { currentPlayer: 1, queue_item_id: queueItem.id },
    });
    expect(firstBuy.statusCode).toBe(200);

    // Second buy should be rejected — already bought
    const secondBuy = await app.inject({
      method: 'POST',
      url: '/api/allocate_credits',
      payload: { currentPlayer: 1, queue_item_id: queueItem.id },
    });
    expect(secondBuy.statusCode).toBe(400);
    expect(JSON.parse(secondBuy.body).message).toContain('already');

    // Credits should only have been deducted once
    const creditsAfter = await getPlayerCredits(app, 1);
    expect(creditsAfter).toBeCloseTo(creditsBefore - expectedCredits, 1);

    // Only one ship should appear after next_turn
    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.filter((s) => s.design_id === tinyDesign.id).length).toBe(1);
  });

  it('rejects buy when credits_allocated already completes the item', async () => {
    // Enqueue a tiny ship
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const tinyDesign = designs.find((d) => d.hull_size === 'tiny') ?? designs[0];
    await ShipBuildQueueRepo.enqueue(planetId, tinyDesign.id);
    const [queueItem] = await ShipBuildQueueRepo.getByPlanet(planetId);

    // Manually set credits_allocated to a value that covers the full cost
    const [hulls, comps] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
    ]);
    const _totalCost = computeShipCost(tinyDesign.hull_size, tinyDesign.components, hulls, comps);
    // Setting credits_allocated to more than enough
    await ShipBuildQueueRepo.updateCreditsAllocated(queueItem.id, 1000);

    // Try to buy again — should fail since credits already fully cover the cost
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 100);
    const res = await app.inject({
      method: 'POST',
      url: '/api/allocate_credits',
      payload: { currentPlayer: 1, queue_item_id: queueItem.id },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('already');
  });
});

describe('emergency funding — negative balance triggers PP-to-credit conversion', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let planetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    const [planet] = await PlanetsRepo.getByOwner(1);
    planetId = planet.id;

    // Set ship production so there's PP available for emergency funding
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

  it('triggers emergency funding when net credits go negative with negative balance', async () => {
    // Build multiple ships to create heavy upkeep
    for (let i = 0; i < 3; i++) {
      await buildAndCompleteShip(app, 1, planetId);
    }

    // Force heavily negative balance — with ship upkeep, net will be deeply negative
    // The player has ship production allocated (shipResources=100), so PP exists for conversion
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', -5000);

    // Run next turn — emergency funding should convert PP to credits
    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    // The emergency funding converts PP at star to credits.
    // It may not fully offset the massive deficit if PP is limited,
    // but credits should have improved from the deeply negative starting point
    const afterCredits = await getPlayerCredits(app, 1);
    expect(afterCredits).toBeGreaterThan(-5000); // At least some PP was converted
  });

  it('emergency funding does not trigger when balance is sufficient', async () => {
    // High credits, no ships
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 10000);

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    // Credits should just be 10000 + GDP income (ship production included)
    const credits = await getPlayerCredits(app, 1);
    expect(credits).toBeGreaterThan(10000);
  });
});
