import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify from 'fastify';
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

const { PlayersRepo } = await import('../db/repositories/PlayersRepo.js');
const { PlayerResearchAllocationRepo } = await import('../db/repositories/PlayerResearchAllocationRepo.js');
const { storeResearchRoute } = await import('../routes/storeResearch.js');
const { gameDataRoute } = await import('../routes/gameData.js');
const { buildGameStateResponse } = await import('../routes/gameStateHelper.js');

async function buildApp() {
  const app = Fastify({ logger: false });
  await app.register(storeResearchRoute);
  await app.register(gameDataRoute);
  await app.ready();
  return app;
}

describe('POST /api/store_research', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
  });

  async function seedPlayer() {
    await PlayersRepo.createPlayers(1);
    await PlayerResearchAllocationRepo.ensureExists(1);
  }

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
    await seedPlayer();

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
    await seedPlayer();

    const res = await app.inject({
      method: 'POST', url: '/api/store_research',
      payload: { currentPlayer: 1, category: 'industry', tech_id: 99999 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('not found');
  });

  it('selects a tech for a category', async () => {
    await seedPlayer();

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
    await seedPlayer();

    // Tech 9 (Mass Production, level 2) requires tech 1
    const res = await app.inject({
      method: 'POST', url: '/api/store_research',
      payload: { currentPlayer: 1, category: 'industry', tech_id: 9 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('Prerequisites');
  });

  it('deselects current tech when tech_id is null', async () => {
    await seedPlayer();
    await PlayerResearchAllocationRepo.setCurrentTech(1, 'industry', 1);

    const res = await app.inject({
      method: 'POST', url: '/api/store_research',
      payload: { currentPlayer: 1, category: 'industry', tech_id: null },
    });
    expect(res.statusCode).toBe(200);

    const techIds = await PlayerResearchAllocationRepo.getCurrentTechIds(1);
    expect(techIds.industry).toBe(null);
  });

  afterEach(async () => {
    await app.close();
  });
});
