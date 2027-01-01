import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame, PlayersRepo, PlanetsRepo } from './integrationFixtures.js';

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

describe('next turn atomicity', () => {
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

  it('rolls back all turn writes when a late phase fails, and retries once', async () => {
    const playerBefore = (await PlayersRepo.getById(1))!;
    const planetBefore = (await PlanetsRepo.getByOwner(1))[0];

    await currentPool.execute(`
      CREATE TRIGGER fail_turn_increment
      BEFORE UPDATE OF turn ON players
      BEGIN
        SELECT RAISE(ABORT, 'injected turn failure');
      END;
    `);

    const failed = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(failed.statusCode).toBeGreaterThanOrEqual(500);

    const playerAfterFailure = (await PlayersRepo.getById(1))!;
    const planetAfterFailure = (await PlanetsRepo.getByOwner(1))[0];
    expect(playerAfterFailure.turn).toBe(playerBefore.turn);
    expect(playerAfterFailure.credits).toBeCloseTo(playerBefore.credits);
    expect(playerAfterFailure.research_points).toBeCloseTo(playerBefore.research_points);
    expect(planetAfterFailure.population).toBeCloseTo(planetBefore.population);
    expect(planetAfterFailure.industry).toBeCloseTo(planetBefore.industry);

    await currentPool.execute('DROP TRIGGER fail_turn_increment');
    const retried = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(retried.statusCode).toBe(200);

    const playerAfterRetry = (await PlayersRepo.getById(1))!;
    expect(playerAfterRetry.turn).toBe(playerBefore.turn + 1);
  });

  it('serializes concurrent next-turn requests without double-applying a turn', async () => {
    const before = (await PlayersRepo.getById(1))!.turn;
    const responses = await Promise.all([
      app.inject({ method: 'POST', url: '/api/next_turn', payload: { currentPlayer: 1 } }),
      app.inject({ method: 'POST', url: '/api/next_turn', payload: { currentPlayer: 1 } }),
    ]);

    expect(responses.map((r) => r.statusCode)).toEqual([200, 200]);
    const after = (await PlayersRepo.getById(1))!.turn;
    expect(after).toBe(before + 2);
  });
});
