import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';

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

import {
  validateBody,
  validatePositiveInt,
  validatePositiveIntArray,
  sendServiceResult,
} from '../routes/helpers.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';

describe('Stage 3 route helpers', () => {
  it('validates bodies and positive integer IDs', () => {
    expect(validateBody(undefined).ok).toBe(false);
    expect(validateBody({ currentPlayer: 1 }).ok).toBe(true);
    expect(validatePositiveInt(1, 'id')).toEqual({ ok: true, value: 1 });
    expect(validatePositiveInt(0, 'id').ok).toBe(false);
    expect(validatePositiveIntArray([1, 2], 'ids', 'invalid', 2).ok).toBe(true);
    expect(validatePositiveIntArray([1], 'ids', 'invalid', 2).ok).toBe(false);
  });

  it('maps ServiceResult failures and successes to HTTP replies', () => {
    const calls: Array<{ status?: number; payload?: unknown }> = [];
    const reply = {
      status(code: number) {
        calls.push({ status: code });
        return {
          send(payload: unknown) {
            calls[calls.length - 1].payload = payload;
          },
        };
      },
      send(payload: unknown) {
        calls.push({ payload });
      },
    } as never;

    sendServiceResult(reply, { ok: false, status: 403, message: 'nope' });
    sendServiceResult(reply, { ok: true, data: { value: 2 } }, (data) => ({
      value: data.value * 2,
    }));

    expect(calls).toEqual([
      { status: 403, payload: { message: 'nope' } },
      { payload: { value: 4 } },
    ]);
  });
});

describe('read-only game state', () => {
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

  it('does not persist explored stars during get_player_game_data', async () => {
    expect(await ExploredStarsRepo.getByPlayer(1)).toEqual([]);

    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(await ExploredStarsRepo.getByPlayer(1)).toEqual([]);

    await ExploredStarsRepo.markExplored(1, [1]);
    expect(await ExploredStarsRepo.getByPlayer(1)).toEqual([1]);
  });

  it('returns a narrow research response from store_research', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_research',
      payload: { currentPlayer: 1, allocation: { industry: 40 } },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.research.allocation.industry).toBe(40);
    expect(body.planets).toBeUndefined();
  });
});
