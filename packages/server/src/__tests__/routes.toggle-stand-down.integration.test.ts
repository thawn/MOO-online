import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';
import type { FastifyInstance } from 'fastify';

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

function setupApp(): Promise<FastifyInstance> {
  return buildApp() as unknown as Promise<FastifyInstance>;
}

describe('POST /api/toggle_defend_only', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await setupApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('activates defend_only at a star', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/toggle_defend_only',
      payload: { currentPlayer: 1, star_id: 1, active: true },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.message).toContain('Defend only activated');
    expect(body.star_updated).toBe(1);
  });

  it('rejects defend_only toggles at a star where the player is not present', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/toggle_defend_only',
      payload: { currentPlayer: 1, star_id: 2, active: true },
    });
    expect(res.statusCode).toBe(403);
  });

  it('rejects invalid currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/toggle_defend_only',
      payload: { currentPlayer: 0, star_id: 1, active: true },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects invalid star_id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/toggle_defend_only',
      payload: { currentPlayer: 1, star_id: 0, active: true },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects missing active boolean', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/toggle_defend_only',
      payload: { currentPlayer: 1, star_id: 1 },
    });
    expect(res.statusCode).toBe(400);
  });
});
