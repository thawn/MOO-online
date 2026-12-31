import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestDb } from './testDb.js';
import { buildApp, PlayersRepo, seedMinimalGame } from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';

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

describe('joint research agreement', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = (await buildApp()) as unknown as FastifyInstance;
    await seedMinimalGame();
    await PlayersRepo.updateColumnForOwner(1, 1, 'turn', 10);
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
    currentPool.close();
  });

  it('signs at standing 5 and applies the 3.5 formation bonus to both players', async () => {
    await DiplomaticStatesRepo.modifyStanding(
      2,
      1,
      5 - (await DiplomaticStatesRepo.getStanding(2, 1))
    );
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'joint_research' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      accepted: true,
      treatyType: 'joint_research',
      standingDelta: 3.5,
    });
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      jointResearchActive: true,
    });
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(3.5);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(8.5);
  });

  it('coexists with trade and the primary treaty, preserving the others on break', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    await TreatiesRepo.createOrReplace(1, 2, 'trade', 1, 1);
    await TreatiesRepo.createOrReplace(1, 2, 'joint_research', 1, 1);

    const broken = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'joint_research' },
    });
    expect(broken.statusCode).toBe(200);
    expect(broken.json().penalty).toBe(-5);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      treatyType: 'non_aggression',
      tradeActive: true,
      jointResearchActive: false,
    });

    const offer = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'joint_research' },
    });
    expect(offer.json().accepted).toBe(true);
    const state = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(state.json().diplomaticStates).toContainEqual(
      expect.objectContaining({
        opponentId: 2,
        treaty: 'non_aggression',
        tradeActive: true,
        jointResearchActive: true,
      })
    );
  });
});
