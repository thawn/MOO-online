import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedSinglePlayer, seedMinimalGame, StarsRepo } from './integrationFixtures.js';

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

// Shared mutable pool
let currentPool: ReturnType<typeof createTestDb>;

describe('set_deployment_target', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('sets deployment target for a star the player owns', async () => {
    // Seed game with 1 player
    const { star } = await seedSinglePlayer();

    // Add a second star
    const [star2] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Alpha',
        x: 0.54,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);

    // Set deployment target from star to star2
    const res = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: {
        currentPlayer: 1,
        star_id: star.id,
        target_star_id: star2.id,
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body.toString());
    expect(body).toEqual({ message: 'Deployment target updated' });

    // Verify the target was set
    const stars = await StarsRepo.getAll();
    const originStar = stars.find((s: any) => s.id === star.id);
    expect(originStar?.deployment_target_star_id).toBe(star2.id);
  });

  it('returns 404 if player does not own a planet at the star', async () => {
    const { star1, star2 } = await seedMinimalGame();

    // Player 2 does not own a planet at star 1
    const res = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: {
        currentPlayer: 2,
        star_id: star1.id,
        target_star_id: star2.id,
      },
    });

    expect(res.statusCode).toBe(403);
  });

  it('returns 400 if target star is the same as origin star', async () => {
    const { star } = await seedSinglePlayer();

    const res = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: {
        currentPlayer: 1,
        star_id: star.id,
        target_star_id: star.id,
      },
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body.toString());
    expect(body).toEqual({ message: 'Target star must be different from origin star' });
  });

  it('clears deployment target when set to null', async () => {
    const { star1, star2 } = await seedMinimalGame();

    // First set a valid target
    await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: {
        currentPlayer: 1,
        star_id: star1.id,
        target_star_id: star2.id,
      },
    });

    // Now clear it
    const res = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: {
        currentPlayer: 1,
        star_id: star1.id,
        target_star_id: null,
      },
    });

    expect(res.statusCode).toBe(200);

    const stars = await StarsRepo.getAll();
    const originStar = stars.find((s: any) => s.id === star1.id);
    expect(originStar?.deployment_target_star_id == null).toBe(true);
  });

  it('returns 404 if target star does not exist', async () => {
    const { star } = await seedSinglePlayer();

    const res = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: {
        currentPlayer: 1,
        star_id: star.id,
        target_star_id: 999,
      },
    });

    expect(res.statusCode).toBe(404);
  });

  it('rejects deployment target beyond max_ship_range', async () => {
    const { star1, star2 } = await seedMinimalGame();
    // star1 at (0.1, 0.1), star2 at (0.9, 0.9) — distance ~1.13, far beyond default 0.1 range

    const res = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: {
        currentPlayer: 1,
        star_id: star1.id,
        target_star_id: star2.id,
      },
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body.toString());
    expect(body.message).toMatch(/beyond maximum ship range/i);
  });

  it('allows deployment target within max_ship_range', async () => {
    const { star1 } = await seedMinimalGame();
    // star1 at (0.1, 0.1) — insert a close star at (0.14, 0.14), distance ~0.057, within 0.1 range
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

    const res = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: {
        currentPlayer: 1,
        star_id: star1.id,
        target_star_id: closeStar.id,
      },
    });

    expect(res.statusCode).toBe(200);

    const stars = await StarsRepo.getAll();
    const originStar = stars.find((s: any) => s.id === star1.id);
    expect(originStar?.deployment_target_star_id).toBe(closeStar.id);
  });
});
