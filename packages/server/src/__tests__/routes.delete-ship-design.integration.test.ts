/**
 * Integration tests for POST /api/delete_ship_design.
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

import { buildApp, ShipDesignsRepo, PlayersRepo } from './integrationFixtures.js';

describe('POST /api/delete_ship_design', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await PlayersRepo.createPlayers(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('returns 400 without request body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/delete_ship_design',
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/delete_ship_design',
      payload: { design_id: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 without design_id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/delete_ship_design',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 200 when design is deleted', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const designId = designs[0].id;

    const res = await app.inject({
      method: 'POST',
      url: '/api/delete_ship_design',
      payload: { currentPlayer: 1, design_id: designId },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toBe('Ship design deleted');
    expect(body.design_id).toBe(designId);

    const deleted = await ShipDesignsRepo.getById(designId);
    expect(deleted).toBeNull();
  });

  it('returns 404 when design is not found', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/delete_ship_design',
      payload: { currentPlayer: 1, design_id: 9999 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 404 when design belongs to another player', async () => {
    await ShipDesignsRepo.copyDefaultsForPlayer(2);
    const designs = await ShipDesignsRepo.getForPlayer(2);
    const designId = designs[0].id;

    const res = await app.inject({
      method: 'POST',
      url: '/api/delete_ship_design',
      payload: { currentPlayer: 1, design_id: designId },
    });
    expect(res.statusCode).toBe(404);
  });
});
