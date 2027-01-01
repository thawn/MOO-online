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

import {
  buildApp,
  seedPlayerForResearch,
  PlayerResearchAllocationRepo,
} from './integrationFixtures.js';

describe('POST /api/store_research', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_research',
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for invalid currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_research',
      payload: { currentPlayer: -1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('updates allocation percentages', async () => {
    await seedPlayerForResearch();

    const res = await app.inject({
      method: 'POST',
      url: '/api/store_research',
      payload: {
        currentPlayer: 1,
        allocation: {
          industry: 40,
          research: 30,
          defense: 10,
          planetology: 10,
          propulsion: 10,
          sociology: 10,
        },
      },
    });
    expect(res.statusCode).toBe(200);

    const alloc = await PlayerResearchAllocationRepo.getPlayerAllocation(1);
    expect(alloc.industry).toBe(40);
    expect(alloc.research).toBe(30);
    expect(alloc.defense).toBe(10);
  });

  it('returns 400 for non-existent level', async () => {
    await seedPlayerForResearch();

    const res = await app.inject({
      method: 'POST',
      url: '/api/store_research',
      payload: { currentPlayer: 1, category: 'industry', level: 99999 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('does not exist');
  });

  it('does not persist allocation changes when level validation fails', async () => {
    await seedPlayerForResearch();
    const before = await PlayerResearchAllocationRepo.getPlayerAllocation(1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/store_research',
      payload: {
        currentPlayer: 1,
        allocation: { industry: 77, research: 23 },
        category: 'industry',
        level: 99999,
      },
    });

    expect(res.statusCode).toBe(400);
    const after = await PlayerResearchAllocationRepo.getPlayerAllocation(1);
    expect(after.industry).toBe(before.industry);
    expect(after.research).toBe(before.research);
  });

  it('selects a level for a category', async () => {
    await seedPlayerForResearch();

    // Level 2 should be the next available (level 1 is auto-researched at galaxy start)
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_research',
      payload: { currentPlayer: 1, category: 'industry', level: 2 },
    });
    expect(res.statusCode).toBe(200);

    const levels = await PlayerResearchAllocationRepo.getCurrentTechLevels(1);
    expect(levels.industry).toBe(2);
  });

  it('rejects level with unmet prerequisites', async () => {
    await seedPlayerForResearch();

    // Level 3 requires level 2 first
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_research',
      payload: { currentPlayer: 1, category: 'industry', level: 3 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('Prerequisites');
  });

  it('deselects current level when level is null', async () => {
    await seedPlayerForResearch();
    await PlayerResearchAllocationRepo.setCurrentTechLevel(1, 'industry', 2);

    const res = await app.inject({
      method: 'POST',
      url: '/api/store_research',
      payload: { currentPlayer: 1, category: 'industry', level: null },
    });
    expect(res.statusCode).toBe(200);

    const levels = await PlayerResearchAllocationRepo.getCurrentTechLevels(1);
    expect(levels.industry).toBe(0);
  });
});
