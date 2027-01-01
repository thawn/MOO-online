import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getTestPool } from './testDb.js';
import { buildApp, seedMinimalGame, PlayersRepo, PlanetsRepo } from './integrationFixtures.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { PendingTreatyOffersRepo } from '../db/repositories/PendingTreatyOffersRepo.js';
import { executeNextTurn } from '../services/nextTurn.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';

vi.mock('../galaxy/generator.js', () => ({ generateGalaxy: vi.fn() }));

describe('next turn atomicity', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    app = await buildApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    await app.close();
  });

  it('rolls back all turn writes when a late phase fails, and retries once', async () => {
    const playerBefore = (await PlayersRepo.getById(1))!;
    const planetBefore = (await PlanetsRepo.getByOwner(1))[0];

    await getTestPool().execute(`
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

    await getTestPool().execute('DROP TRIGGER fail_turn_increment');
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

  it('serializes a concurrent mutation behind a slow turn transaction', async () => {
    const planetBefore = (await PlanetsRepo.getByOwner(1))[0];
    let releaseTurn!: () => void;
    const turnGate = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    let markEntered!: () => void;
    const enteredTurn = new Promise<void>((resolve) => {
      markEntered = resolve;
    });
    const originalUpdateMany = PlanetsRepo.updateMany;
    const spy = vi.spyOn(PlanetsRepo, 'updateMany').mockImplementation(async (planets) => {
      markEntered();
      await turnGate;
      return originalUpdateMany.call(PlanetsRepo, planets);
    });

    try {
      const turnPromise = app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      await enteredTurn;

      let mutationResolved = false;
      const mutationPromise = app
        .inject({
          method: 'POST',
          url: '/api/store_user_input',
          payload: {
            currentPlayer: 1,
            planets: { [planetBefore.id]: { name: 'Renamed During Turn' } },
          },
        })
        .then((res) => {
          mutationResolved = true;
          return res;
        });

      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(mutationResolved).toBe(false);

      releaseTurn();
      const [turnRes, mutationRes] = await Promise.all([turnPromise, mutationPromise]);
      expect(turnRes.statusCode).toBe(200);
      expect(mutationRes.statusCode).toBe(200);
    } finally {
      releaseTurn();
      spy.mockRestore();
    }

    const planetAfter = await PlanetsRepo.getById(planetBefore.id);
    expect(planetAfter?.name).toBe('Renamed During Turn');
  });

  it('runs turns for different game IDs without global serialization', async () => {
    const originalPending = PendingTreatyOffersRepo.getPendingForRecipient;
    const gameIdSpy = vi
      .spyOn(GameConfigRepo, 'getGameId')
      .mockResolvedValueOnce(101)
      .mockResolvedValueOnce(202);
    const pendingSpy = vi
      .spyOn(PendingTreatyOffersRepo, 'getPendingForRecipient')
      .mockImplementation(async (playerId: number) => {
        if (playerId === 1) {
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        return originalPending.call(PendingTreatyOffersRepo, playerId);
      });

    try {
      const order: number[] = [];
      const first = executeNextTurn(1).then((result) => {
        order.push(1);
        return result;
      });
      const second = executeNextTurn(2).then((result) => {
        order.push(2);
        return result;
      });
      await Promise.all([first, second]);
      expect(order).toEqual([2, 1]);
    } finally {
      gameIdSpy.mockRestore();
      pendingSpy.mockRestore();
    }
  });

  it('rolls back AI planning writes when a later turn phase fails', async () => {
    expect(await ExploredStarsRepo.getByPlayer(2)).toEqual([]);

    await getTestPool().execute(`
      CREATE TRIGGER fail_turn_increment_after_planning
      BEFORE UPDATE OF turn ON players
      BEGIN
        SELECT RAISE(ABORT, 'injected late turn failure');
      END;
    `);

    const failed = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(failed.statusCode).toBeGreaterThanOrEqual(500);

    expect(await ExploredStarsRepo.getByPlayer(2)).toEqual([]);
  });
});
