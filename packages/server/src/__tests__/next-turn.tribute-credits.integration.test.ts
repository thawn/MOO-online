import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeTotalCreditGeneration } from '@mooo/shared';
import type { GameStateResponse } from '@mooo/shared';
import { createTestDb } from './testDb.js';
import { buildApp, PlanetsRepo, PlayersRepo, StarsRepo } from './integrationFixtures.js';
import { TributesRepo } from '../db/repositories/TributesRepo.js';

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

describe('next_turn tribute credits', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await PlayersRepo.createPlayers(3);
    const [star] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Sol',
        x: 0.5,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    await PlanetsRepo.insertMany(
      [1, 2, 3].map((owner) => ({
        star_id: star.id,
        name: `Planet ${owner}`,
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: owner,
        population: 2,
        industry: 50,
        troops: 0,
      }))
    );
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 1000);
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 0);
    await PlayersRepo.updateColumnForOwner(3, 3, 'credits', 0);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('keeps turn income and applies multiple tributes from the same payer', async () => {
    await TributesRepo.create(1, 2, 10, 3, 0, 0, 0, 1);
    await TributesRepo.create(1, 3, 20, 3, 0, 0, 0, 1);

    const tributes = await TributesRepo.getForPlayer(1);
    expect([...tributes.keys()].sort()).toEqual([2, 3]);

    const startingCredits = (await PlayersRepo.getById(1))!.credits;
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    expect(res.statusCode).toBe(200);
    const state = res.json() as GameStateResponse;
    const planetCredits = computeTotalCreditGeneration(
      Object.values(state.planets.owned),
      state.players.player['1'],
      state.config.planetSpecials,
      state.config.techBonuses
    );
    // Tribute funds were deducted when each agreement was created; later turns
    // release recipient installments without debiting the payer again.
    expect(state.players.player['1'].credits).toBeCloseTo(startingCredits + planetCredits);
  });
});
