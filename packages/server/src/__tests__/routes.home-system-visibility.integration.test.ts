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

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

const { generateGalaxy: mockGenerateGalaxy } = await import('../galaxy/generator.js');

import { buildMinimalApp, PlayersRepo, StarsRepo, PlanetsRepo } from './integrationFixtures.js';

interface SeededGalaxy {
  p1HomeSystemPlanetId: number;
  p2HomeSystemPlanetId: number;
}

async function seedGalaxyWithHomeSystemPlanets(): Promise<SeededGalaxy> {
  await PlayersRepo.createPlayers(2);
  const [star1, star2] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Sol',
      x: 0.1,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'yellow',
      name: 'Alpha Centauri',
      x: 0.9,
      y: 0.9,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);
  const insertedPlanets = await PlanetsRepo.insertMany([
    {
      star_id: star1.id,
      name: 'Earth',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 1,
      population: 2,
      industry: 50,
      troops: 0,
    },
    {
      star_id: star1.id,
      name: 'Mars',
      environment: 'desert',
      size: 'small',
      special: 'none',
      max_pop: 5.6,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
    {
      star_id: star2.id,
      name: 'New Eden',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 2,
      population: 2,
      industry: 50,
      troops: 0,
    },
    {
      star_id: star2.id,
      name: 'Alpha Centauri II',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
  ]);
  return {
    p1HomeSystemPlanetId: insertedPlanets[1].id,
    p2HomeSystemPlanetId: insertedPlanets[3].id,
  };
}

describe('POST /api/new_galaxy home system visibility', () => {
  let app: Awaited<ReturnType<typeof buildMinimalApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    vi.clearAllMocks();
    app = await buildMinimalApp();
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  async function exploredIdsFor(playerId: number): Promise<number[]> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: playerId },
    });
    expect(res.statusCode).toBe(200);
    return Object.values(res.json().planets.explored as Record<string, { id: number }>).map(
      (planet) => planet.id
    );
  }

  it('marks all home system planets as explored on turn 1', async () => {
    let seeded!: SeededGalaxy;
    vi.mocked(mockGenerateGalaxy).mockImplementation(async () => {
      seeded = await seedGalaxyWithHomeSystemPlanets();
      return 1;
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: { currentPlayer: 1, num_players: 2, num_stars: 10 },
    });
    expect(res.statusCode).toBe(200);

    const p1ResponsePlanets = res.json().planets.explored as Record<string, { id: number }>;
    expect(Object.values(p1ResponsePlanets).map((p) => p.id)).toContain(
      seeded.p1HomeSystemPlanetId
    );

    const p1Explored = await exploredIdsFor(1);
    expect(p1Explored).toContain(seeded.p1HomeSystemPlanetId);
    expect(p1Explored).not.toContain(seeded.p2HomeSystemPlanetId);

    const p2Explored = await exploredIdsFor(2);
    expect(p2Explored).toContain(seeded.p2HomeSystemPlanetId);
    expect(p2Explored).not.toContain(seeded.p1HomeSystemPlanetId);
  });
});
