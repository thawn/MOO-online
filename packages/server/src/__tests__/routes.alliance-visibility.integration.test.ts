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

import { buildApp, PlanetsRepo, seedMinimalGame } from './integrationFixtures.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';

describe('alliance shared explored planets', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let remotePlanetId: number;
  let remoteStarId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    const [remotePlanet] = await PlanetsRepo.getByOwner(2);
    remotePlanetId = remotePlanet.id;
    remoteStarId = remotePlanet.star_id;
    await ExploredStarsRepo.markExplored(2, [remoteStarId]);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  async function exploredIdsForPlayer1(): Promise<number[]> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    return Object.values(res.json().planets.explored as Record<string, { id: number }>).map(
      (planet) => planet.id
    );
  }

  it('shares explored planets with an ally', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    expect(await exploredIdsForPlayer1()).toContain(remotePlanetId);
  });

  it('does not share explored planets without an alliance', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    expect(await exploredIdsForPlayer1()).not.toContain(remotePlanetId);
  });
});
