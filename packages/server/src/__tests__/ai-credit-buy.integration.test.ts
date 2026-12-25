/**
 * Integration tests for AI credit buying via the AI applier.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  applyAiAction,
  buildApp,
  PlanetsRepo,
  PlayersRepo,
  ShipBuildQueueRepo,
  ShipDesignsRepo,
  ShipsRepo,
  seedMinimalGame,
} from './integrationFixtures.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { computeShipCost } from '@mooo/shared';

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

async function expectedCreditsFor(designId: number): Promise<number> {
  const designs = await ShipDesignsRepo.getForPlayer(1);
  const design = designs.find((d) => d.id === designId) ?? designs[0];
  const [hulls, comps] = await Promise.all([
    GameConfigRepo.getHullSizes(),
    GameConfigRepo.getShipComponents(),
  ]);
  const totalCost = computeShipCost(design.hull_size, design.components, hulls, comps);
  return Math.ceil(totalCost / 0.5);
}

async function getCredits(playerId: number): Promise<number> {
  const player = await PlayersRepo.getById(playerId);
  return player?.credits ?? 0;
}

describe('AI credit buying applier', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let planetId: number;
  let starId: number;
  let tinyDesignId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    const [planet] = await PlanetsRepo.getByOwner(1);
    planetId = planet.id;
    starId = planet.star_id;
    const designs = await ShipDesignsRepo.getForPlayer(1);
    tinyDesignId = (designs.find((d) => d.hull_size === 'tiny') ?? designs[0]).id;
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('allocateCredits action spends credits on an existing queue item', async () => {
    await ShipBuildQueueRepo.enqueue(planetId, tinyDesignId);
    const [item] = await ShipBuildQueueRepo.getByPlanet(planetId);
    const expected = await expectedCreditsFor(tinyDesignId);
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', expected + 10);

    const result = await applyAiAction(1, { type: 'allocateCredits', queueItemId: item.id });

    expect(result?.ok).toBe(true);
    expect(await getCredits(1)).toBeCloseTo(10, 1);
    const updated = await ShipBuildQueueRepo.getById(item.id);
    expect(updated?.credits_allocated).toBe(expected);
  });

  it('buildShip with buyWithCredits enqueues and pays for the ship', async () => {
    const expected = await expectedCreditsFor(tinyDesignId);
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', expected + 10);

    const result = await applyAiAction(1, {
      type: 'buildShip',
      starId,
      designId: tinyDesignId,
      buyWithCredits: true,
    });

    expect(result?.ok).toBe(true);
    expect(await getCredits(1)).toBeCloseTo(10, 1);
    const queue = await ShipBuildQueueRepo.getByPlanet(planetId);
    expect(queue).toHaveLength(1);
    expect(queue[0].design_id).toBe(tinyDesignId);
    expect(queue[0].credits_allocated).toBe(expected);
  });

  it('leaves the ship queued when credits are insufficient', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 0);

    const result = await applyAiAction(1, {
      type: 'buildShip',
      starId,
      designId: tinyDesignId,
      buyWithCredits: true,
    });

    expect(result?.ok).toBe(false);
    const queue = await ShipBuildQueueRepo.getByPlanet(planetId);
    expect(queue).toHaveLength(1);
    expect(queue[0].credits_allocated).toBe(0);
  });

  it('completes the credit-bought ship on the next turn', async () => {
    const expected = await expectedCreditsFor(tinyDesignId);
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', expected + 10);

    await applyAiAction(1, {
      type: 'buildShip',
      starId,
      designId: tinyDesignId,
      buyWithCredits: true,
    });

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    const queueAfter = await ShipBuildQueueRepo.getByPlanet(planetId);
    expect(queueAfter).toHaveLength(0);
    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.some((s) => s.design_id === tinyDesignId)).toBe(true);
  });
});
