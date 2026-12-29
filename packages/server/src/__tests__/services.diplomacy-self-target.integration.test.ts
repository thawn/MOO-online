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

import { buildApp, seedMinimalGame } from './integrationFixtures.js';

describe('diplomacy services reject self-targeting', () => {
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

  it.each([
    [
      'send_gift',
      {
        currentPlayer: 1,
        opponentId: 1,
        sweeteners: { credits: 10, techIds: [], planetIds: [] },
      },
    ],
    ['offer_tribute', { currentPlayer: 1, opponentId: 1, amountPerTurn: 1, duration: 1 }],
    ['break_tribute', { currentPlayer: 1, opponentId: 1 }],
    [
      'trade_tech',
      { currentPlayer: 1, opponentId: 1, techIdWanted: 1, techIdOffered: 2, creditAmount: 0 },
    ],
    ['offer_treaty', { currentPlayer: 1, opponentId: 1, treatyType: 'peace' }],
    ['break_treaty', { currentPlayer: 1, opponentId: 1, treatyType: 'peace' }],
  ])('rejects self-target for %s', async (route, payload) => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/${route}`,
      payload,
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().message.toLowerCase()).toContain('yourself');
  });
});
