import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeTotalCreditGeneration } from '@mooo/shared';
import type { GameStateResponse } from '@mooo/shared';
import { createTestDb } from './testDb.js';
import { buildApp, PlanetsRepo, PlayersRepo, seedMinimalGame } from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';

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

describe('next_turn trade treaty', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    const [planet1] = await PlanetsRepo.getByOwner(1);
    const [planet2] = await PlanetsRepo.getByOwner(2);
    await PlanetsRepo.updateColumn(planet2.id, 'star_id', planet1.star_id);
    await TreatiesRepo.createOrReplace(1, 2, 'trade', 1, 1);
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('pays trade revenue, exposes it, and improves the recipient standing', async () => {
    const startingCredits = (await PlayersRepo.getById(1))!.credits;
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    expect(res.statusCode).toBe(200);
    const state = res.json() as GameStateResponse;
    const player = state.players.player['1'];
    const planetIncomes = Object.values(state.planets.owned);
    const planetCredits = computeTotalCreditGeneration(
      planetIncomes,
      player,
      state.config.planetSpecials,
      state.config.techBonuses
    );
    const tradeIncome = Object.values(state.tradeIncomeByPlanet ?? {}).reduce(
      (total, income) => total + income,
      0
    );

    expect(tradeIncome).toBeGreaterThan(0);
    expect(player.credits).toBeCloseTo(startingCredits + planetCredits + tradeIncome);
    expect(state.diplomaticStates[0].ownTradeIncome).toBeGreaterThan(0);
    expect(state.diplomaticStates[0].partnerTradeIncome).toBeGreaterThan(0);
    expect(state.diplomaticStates[0].standing).toBeGreaterThan(0);
    expect(await PlayersRepo.getById(1)).toMatchObject({ credits: player.credits });
  });
});
