import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() { return currentPool; },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(
      `DELETE FROM sqlite_sequence WHERE name = '${tableName}'`,
    );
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
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/store_research',
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for invalid currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/store_research',
      payload: { currentPlayer: -1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('updates allocation percentages', async () => {
    await seedPlayerForResearch();

    const res = await app.inject({
      method: 'POST', url: '/api/store_research',
      payload: {
        currentPlayer: 1,
        allocation: { industry: 40, research: 30, defense: 10, planetology: 10, propulsion: 10 },
      },
    });
    expect(res.statusCode).toBe(200);

    const alloc = await PlayerResearchAllocationRepo.getPlayerAllocation(1);
    expect(alloc.industry).toBe(40);
    expect(alloc.research).toBe(30);
    expect(alloc.defense).toBe(10);
  });

  it('returns 400 for non-existent tech', async () => {
    await seedPlayerForResearch();

    const res = await app.inject({
      method: 'POST', url: '/api/store_research',
      payload: { currentPlayer: 1, category: 'industry', tech_id: 99999 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('not found');
  });

  it('selects a tech for a category', async () => {
    await seedPlayerForResearch();

    // Tech 1 (Basic Furnaces, industry, level 1, no prereqs) should be available
    const res = await app.inject({
      method: 'POST', url: '/api/store_research',
      payload: { currentPlayer: 1, category: 'industry', tech_id: 1 },
    });
    expect(res.statusCode).toBe(200);

    const techIds = await PlayerResearchAllocationRepo.getCurrentTechIds(1);
    expect(techIds.industry).toBe(1);
  });

  it('rejects tech with unmet prerequisites', async () => {
    await seedPlayerForResearch();

    // Tech 9 (Mass Production, level 2) requires tech 1
    const res = await app.inject({
      method: 'POST', url: '/api/store_research',
      payload: { currentPlayer: 1, category: 'industry', tech_id: 9 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('Prerequisites');
  });

  it('deselects current tech when tech_id is null', async () => {
    await seedPlayerForResearch();
    await PlayerResearchAllocationRepo.setCurrentTech(1, 'industry', 1);

    const res = await app.inject({
      method: 'POST', url: '/api/store_research',
      payload: { currentPlayer: 1, category: 'industry', tech_id: null },
    });
    expect(res.statusCode).toBe(200);

    const techIds = await PlayerResearchAllocationRepo.getCurrentTechIds(1);
    expect(techIds.industry).toBe(null);
  });
});
