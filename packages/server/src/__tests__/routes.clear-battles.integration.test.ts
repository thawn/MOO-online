/**
 * Integration tests for POST /api/clear_battles and POST /api/clear_battle.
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

import { buildApp, BattleResultsRepo, PlayersRepo } from './integrationFixtures.js';

describe('POST /api/clear_battles', () => {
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
      url: '/api/clear_battles',
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/clear_battles',
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 200 on success', async () => {
    await PlayersRepo.createPlayers(2);
    await BattleResultsRepo.insert(1, 1, JSON.stringify({ test: true }));
    await BattleResultsRepo.insert(1, 2, JSON.stringify({ test: true }));

    const res = await app.inject({
      method: 'POST',
      url: '/api/clear_battles',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().message).toBe('success');

    const remaining = await BattleResultsRepo.getForPlayer(1);
    expect(remaining).toHaveLength(0);
  });
});

describe('POST /api/clear_battle', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let battleId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await PlayersRepo.createPlayers(2);
    const id = await BattleResultsRepo.insert(1, 1, JSON.stringify({ test: true }));
    battleId = id;
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('returns 400 without body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/clear_battle',
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 without battleId', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/clear_battle',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/clear_battle',
      payload: { battleId: battleId },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 200 on success', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/clear_battle',
      payload: { battleId: battleId, currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().message).toBe('success');

    const remaining = await BattleResultsRepo.getForPlayer(1);
    expect(remaining).toHaveLength(0);
  });

  it('does not delete another player battle', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/clear_battle',
      payload: { battleId: battleId, currentPlayer: 2 },
    });
    expect(res.statusCode).toBe(404);

    const remaining = await BattleResultsRepo.getForPlayer(1);
    expect(remaining).toHaveLength(1);
  });
});
