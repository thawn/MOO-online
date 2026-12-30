/**
 * Integration tests for treaty cooldown bypass on war declarations.
 *
 * Verifies that war treaty proposals bypass the TREATY_COOLDOWN_TURNS restriction
 * while other treaty types remain subject to cooldown.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame, PlayersRepo } from './integrationFixtures.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';

// ----------------------------------------------------------------
// Shared mutable pool — reassigned in beforeEach
// ----------------------------------------------------------------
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

// ================================================================
// War cooldown bypass
// ================================================================

describe('POST /api/offer_treaty — war cooldown bypass', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();

    // Set player turn to 10 so cooldown math is predictable
    await PlayersRepo.updateColumnForOwner(1, 1, 'turn', 10);

    // Set standing to negative so war can be offered
    await DiplomaticStatesRepo.modifyStanding(1, 2, -60);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('allows war declaration on cooldown', async () => {
    // Set lastProposalTurn to 10 (current turn), so we're on cooldown
    await TreatiesRepo.setLastProposalTurn(1, 2, 10);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'war',
      },
    });

    const body = JSON.parse(res.body);
    // Should NOT return cooldown error — war bypasses cooldown
    expect(body.message).not.toContain('cooldown');
  });

  it('blocks non-war treaty on cooldown', async () => {
    // Set lastProposalTurn with war treaty (not peace, since positive treaties lift cooldown)
    await TreatiesRepo.createOrReplace(1, 2, 'war', 10, 10);

    // Set standing positive for non-war treaty (opponent toward player, used for acceptance)
    await DiplomaticStatesRepo.modifyStanding(2, 1, 50);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
      },
    });

    const body = JSON.parse(res.body);
    expect(body.message).toContain('cooldown');
  });

  it('allows non-war treaty after cooldown expires', async () => {
    // Set lastProposalTurn to 5, current turn 10, cooldown = 3, expired
    await TreatiesRepo.setLastProposalTurn(1, 2, 5);

    // Set standing positive for non-war treaty (opponent toward player, used for acceptance)
    const existing = await DiplomaticStatesRepo.getStanding(2, 1);
    await DiplomaticStatesRepo.modifyStanding(2, 1, 100 - existing);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
      },
    });

    const body = JSON.parse(res.body);
    expect(body.message).not.toContain('cooldown');
  });

  it('allows war declaration regardless of standing with a penalty', async () => {
    // Set opponent's standing toward player to positive
    await DiplomaticStatesRepo.modifyStanding(2, 1, 80);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'war',
      },
    });

    const body = JSON.parse(res.body);
    expect(res.statusCode).toBe(200);
    expect(body.message).not.toContain('positive standing');
  });

  it('allows war declaration immediately after a non-aggression treaty offer', async () => {
    // First, offer non_aggression to set lastProposalTurn
    // Set opponent's standing toward player for acceptance
    const existingStanding = await DiplomaticStatesRepo.getStanding(2, 1);
    await DiplomaticStatesRepo.modifyStanding(2, 1, 50 - existingStanding);

    const treatyRes = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
      },
    });
    expect(treatyRes.statusCode).toBe(200);

    // Now immediately try war — bypasses cooldown
    const warRes = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'war',
      },
    });

    const warBody = JSON.parse(warRes.body);
    // Should not fail with cooldown error
    expect(warBody.message).not.toContain('cooldown');
  });
});

describe('POST /api/offer_treaty — trade agreement', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    await PlayersRepo.updateColumnForOwner(1, 1, 'turn', 10);
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
    currentPool.close();
  });

  it('accepts at neutral standing and improves both standings by 2.5', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'trade' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ accepted: true, treatyType: 'trade', standingDelta: 2.5 });
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.tradeActive).toBe(true);
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(2.5);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(2.5);
  });

  it('copies the species trade base to newly created players', async () => {
    await currentPool.execute("UPDATE species SET trade_revenue_base = 0.8 WHERE name = 'Human'");
    const players = await PlayersRepo.createPlayers(2, ['Human', 'Human']);
    expect(players.map((player) => player.trade_revenue_base)).toEqual([0.8, 0.8]);
  });

  it.each(['ceasefire', 'peace', 'non_aggression', 'mutual_defense', 'alliance'] as const)(
    'coexists with %s and permits independent cancellation',
    async (treatyType) => {
      await TreatiesRepo.createOrReplace(1, 2, treatyType, 2, 2);
      const offer = await app.inject({
        method: 'POST',
        url: '/api/offer_treaty',
        payload: { currentPlayer: 1, opponentId: 2, treatyType: 'trade' },
      });
      expect(offer.json().accepted).toBe(true);
      expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
        treatyType,
        tradeActive: true,
      });
      const state = await app.inject({
        method: 'POST',
        url: '/api/get_player_game_data',
        payload: { currentPlayer: 1 },
      });
      expect(state.json().diplomaticStates).toContainEqual(
        expect.objectContaining({ opponentId: 2, treaty: treatyType, tradeActive: true })
      );
      const broken = await app.inject({
        method: 'POST',
        url: '/api/break_treaty',
        payload: { currentPlayer: 1, opponentId: 2, treatyType: 'trade' },
      });
      expect(broken.statusCode).toBe(200);
      expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
        treatyType,
        tradeActive: false,
      });
    }
  );

  it('preserves trade when the main treaty is upgraded or broken, but ends it on war', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 2, 2);
    await TreatiesRepo.createOrReplace(1, 2, 'trade', 3, 3);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 4, 4);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      treatyType: 'alliance',
      tradeActive: true,
    });
    await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'alliance' },
    });
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      treatyType: 'trade',
      tradeActive: true,
    });
    const war = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'war' },
    });
    expect(war.json().accepted).toBe(true);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      treatyType: 'war',
      tradeActive: false,
    });
    await PlayersRepo.updateColumnForOwner(1, 1, 'turn', 20);
    const trade = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'trade' },
    });
    expect(trade.statusCode).toBe(400);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.tradeActive).toBe(false);
  });
});

// ================================================================
// Standing-improving actions do not lift cooldown
// ================================================================

describe('POST /api/offer_treaty — standing improvements do not lift cooldown', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();

    await PlayersRepo.updateColumnForOwner(1, 1, 'turn', 10);
  });

  describe('POST /api/offer_treaty — treaty upgrades', () => {
    let app: Awaited<ReturnType<typeof buildApp>>;

    beforeEach(async () => {
      currentPool = createTestDb();
      app = await buildApp();
      await seedMinimalGame();
      await PlayersRepo.updateColumnForOwner(1, 1, 'turn', 10);
      await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 2, 2);
      await DiplomaticStatesRepo.ensureExists(1, 2);
      await DiplomaticStatesRepo.ensureExists(2, 1);
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await app.close();
      currentPool.close();
    });

    it.each([
      { roll: 0.999, accepted: false, treaty: 'non_aggression', createdTurn: 2 },
      { roll: 0, accepted: true, treaty: 'mutual_defense', createdTurn: 11 },
    ])('preserves or replaces the pact when accepted is $accepted', async (scenario) => {
      vi.spyOn(Math, 'random').mockReturnValue(scenario.roll);
      const res = await app.inject({
        method: 'POST',
        url: '/api/offer_treaty',
        payload: { currentPlayer: 1, opponentId: 2, treatyType: 'mutual_defense' },
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().accepted).toBe(scenario.accepted);
      expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
        treatyType: scenario.treaty,
        createdTurn: scenario.createdTurn,
        lastProposalTurn: 11,
      });
      for (const [currentPlayer, opponentId] of [
        [1, 2],
        [2, 1],
      ]) {
        const state = await app.inject({
          method: 'POST',
          url: '/api/get_player_game_data',
          payload: { currentPlayer },
        });
        expect(state.statusCode).toBe(200);
        expect(state.json().diplomaticStates).toContainEqual(
          expect.objectContaining({ opponentId, treaty: scenario.treaty, lastProposalTurn: 11 })
        );
      }

      if (!scenario.accepted) {
        expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(0);
        expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(0);
        const retry = await app.inject({
          method: 'POST',
          url: '/api/offer_treaty',
          payload: { currentPlayer: 1, opponentId: 2, treatyType: 'mutual_defense' },
        });
        expect(retry.statusCode).toBe(400);
        expect(retry.json().message).toContain('cooldown');
      }
    });
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('still blocks a non-war treaty when standing improved after the last proposal', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'peace', 5, 10);
    await TreatiesRepo.setStandingImprovedTurn(1, 2, 11);

    const existing = await DiplomaticStatesRepo.getStanding(2, 1);
    await DiplomaticStatesRepo.modifyStanding(2, 1, 50 - existing);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
      },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('cooldown');
  });

  it('allows a non-war treaty once the cooldown expires', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'peace', 5, 9);

    const existing = await DiplomaticStatesRepo.getStanding(2, 1);
    await DiplomaticStatesRepo.modifyStanding(2, 1, 50 - existing);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
      },
    });

    const body = JSON.parse(res.body);
    expect(body.message).not.toContain('cooldown');
  });

  it('blocks non-war treaty when standing improved before the last proposal', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'war', 10, 10);
    await TreatiesRepo.setStandingImprovedTurn(1, 2, 5);

    const existing = await DiplomaticStatesRepo.getStanding(2, 1);
    await DiplomaticStatesRepo.modifyStanding(2, 1, 30 - existing);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'ceasefire',
      },
    });

    const body = JSON.parse(res.body);
    expect(body.message).toContain('cooldown');
  });

  it('war declaration bypasses cooldown regardless', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'peace', 5, 10);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'war',
      },
    });

    const body = JSON.parse(res.body);
    expect(body.message).not.toContain('cooldown');
  });
});
