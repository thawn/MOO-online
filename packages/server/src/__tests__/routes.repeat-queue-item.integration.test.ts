/**
 * Integration tests for POST /api/repeat_queue_item.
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

vi.mock('../galaxy/generator.js', () => ({ generateGalaxy: vi.fn() }));

import {
  buildApp,
  ShipBuildQueueRepo,
  ShipDesignsRepo,
  PlayersRepo,
  StarsRepo,
  PlanetsRepo,
} from './integrationFixtures.js';

describe('POST /api/repeat_queue_item', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('returns 400 without body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/repeat_queue_item',
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/repeat_queue_item',
      payload: { star_id: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 without star_id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/repeat_queue_item',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 403 when no owned planet at star', async () => {
    await PlayersRepo.createPlayers(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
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
    await PlanetsRepo.insertMany([
      {
        star_id: star.id,
        name: 'Earth',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 2,
        population: 2,
        industry: 50,
        troops: 0,
      },
    ]);

    const res = await app.inject({
      method: 'POST',
      url: '/api/repeat_queue_item',
      payload: { currentPlayer: 1, star_id: star.id },
    });
    expect(res.statusCode).toBe(403);
  });

  it('returns 400 when no real queue item to repeat (empty queue)', async () => {
    await PlayersRepo.createPlayers(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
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
    ]);

    const res = await app.inject({
      method: 'POST',
      url: '/api/repeat_queue_item',
      payload: { currentPlayer: 1, star_id: star.id },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 200 when repeat item is successfully queued', async () => {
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
    const [planet] = await PlanetsRepo.insertMany([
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
    ]);

    // Seed a real ship build queue item on the planet
    const designs = await ShipDesignsRepo.getForPlayer(1);
    await ShipBuildQueueRepo.enqueue(planet.id, designs[0].id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/repeat_queue_item',
      payload: { currentPlayer: 1, star_id: star.id },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toBe('Repeat item added to queue');
    expect(body.queue_item_id).toBeGreaterThan(0);
  });
});
