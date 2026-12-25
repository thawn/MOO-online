/**
 * Tests for combat standing effects:
 * - Surrendered unarmed ships are gifts, not losses or attacks.
 * - Destroyed unarmed ships count as own losses only.
 * - Failed attacks never increase standing.
 * - Joint-attack bonus only applies to real combat.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { seedMinimalGame, PlayersRepo } from './integrationFixtures.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { applyCombatPenalties } from '../services/nextTurn/diplomacy/standing.js';
import type { BattleResult, GroundBattleResult, Player } from '@mooo/shared';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

function makeSpaceBattle(overrides: Partial<BattleResult> = {}): BattleResult {
  return {
    star_id: 1,
    starName: 'Sol',
    attackerOwnerId: 1,
    defenderOwnerId: 2,
    rounds: [],
    attackerSurvivors: [],
    defenderSurvivors: [],
    attackerRetreated: false,
    defenderRetreated: false,
    winnerOwnerId: null,
    interceptingPlayerId: null,
    isClearAttack: false,
    ...overrides,
  };
}

function makeGroundBattle(overrides: Partial<GroundBattleResult> = {}): GroundBattleResult {
  return {
    battleType: 'ground',
    planetId: 1,
    planetName: 'Earth',
    starName: 'Sol',
    attackerOwnerId: 1,
    defenderOwnerId: 2,
    attackerTroopsSent: 100,
    defenderTroopsInitial: 50,
    planetDefense: 1,
    attackerSurvivors: 0,
    defenderSurvivors: 20,
    attackerWon: false,
    rounds: [{ round: 1, attackerDamageDealt: 0, defenderDamageDealt: 100 }],
    planetPopulation: 0,
    planetSpecial: 'none',
    ...overrides,
  };
}

describe('applyCombatPenalties', () => {
  beforeEach(async () => {
    currentPool = createTestDb();
    await seedMinimalGame();
  });

  afterEach(() => {
    currentPool.close();
  });

  it('treats surrendered unarmed ships as a monetary gift to the capturer', async () => {
    const players = await PlayersRepo.getAll();
    const battle = makeSpaceBattle({
      attackerOwnerId: 2,
      defenderOwnerId: 1,
      winnerOwnerId: 1,
      rounds: [],
      surrenderedShips: [
        {
          shipId: 10,
          shipName: 'Colony Ship',
          previousOwnerId: 2,
          newOwnerId: 1,
          ppCost: 100,
        },
      ],
    });

    await applyCombatPenalties(
      [battle],
      players,
      new Map(),
      new Map([
        [1, 50],
        [2, 50],
      ]),
      5
    );

    // Capturer (1) gains standing toward giver (2): 100 PP = 200 credits -> 8
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(8);
    // Giver does not receive a loss penalty for surrendered ships
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(0);
    expect(await TreatiesRepo.getStandingImprovedTurn(2, 1)).toBe(5);
  });

  it('counts destroyed unarmed ships as own losses only', async () => {
    const players = await PlayersRepo.getAll();
    const battle = makeSpaceBattle({
      attackerOwnerId: 2,
      defenderOwnerId: 1,
      winnerOwnerId: 1,
      rounds: [],
      destroyedUnarmedShips: [{ shipId: 11, shipName: 'Scout' }],
    });

    await applyCombatPenalties(
      [battle],
      players,
      new Map(),
      new Map([
        [1, 50],
        [2, 50],
      ]),
      1
    );

    // 100 PP = 200 credits; income 50 -> standing delta 8
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(-8);
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(0);
  });

  it('does not increase defender standing when an attacker loses a clear attack', async () => {
    const players = await PlayersRepo.getAll();
    const battle = makeSpaceBattle({
      attackerOwnerId: 1,
      defenderOwnerId: 2,
      winnerOwnerId: 2,
      isClearAttack: true,
      rounds: [
        {
          round: 1,
          attackerDamageDealt: 0,
          defenderDamageDealt: 100,
          attackerShipsDestroyed: [],
          defenderShipsDestroyed: [],
        },
      ],
    });

    await applyCombatPenalties(
      [battle],
      players,
      new Map(),
      new Map([
        [1, 50],
        [2, 50],
      ]),
      1
    );

    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(-8);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(0);
  });

  it('does not increase defender standing when a ground attacker loses', async () => {
    const players = await PlayersRepo.getAll();
    const battle = makeGroundBattle();

    await applyCombatPenalties(
      [battle],
      players,
      new Map(),
      new Map([
        [1, 50],
        [2, 50],
      ]),
      1
    );

    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(-8);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(0);
  });

  it('applies the planet value formula with defender income and special on planet loss', async () => {
    const players = await PlayersRepo.getAll();
    const battle = makeGroundBattle({
      attackerOwnerId: 1,
      defenderOwnerId: 2,
      attackerWon: true,
      planetPopulation: 2,
      planetSpecial: 'rich',
      rounds: [{ round: 1, attackerDamageDealt: 0, defenderDamageDealt: 0 }],
    });

    await applyCombatPenalties(
      [battle],
      players,
      new Map(),
      new Map([
        [1, 50],
        [2, 100],
      ]),
      1
    );

    // Defender income 100: colony ship donation = 10, pop 2 = 20, rich x2 = 60
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(-60);
  });

  it('applies joint-attack bonus for real combat against a common enemy', async () => {
    const players = await PlayersRepo.getAll();
    const thirdParty = { ...players[0], id: 3 } as Player;
    await DiplomaticStatesRepo.modifyStanding(3, 2, -50);

    const battle = makeSpaceBattle({
      attackerOwnerId: 1,
      defenderOwnerId: 2,
      winnerOwnerId: 1,
      rounds: [
        {
          round: 1,
          attackerDamageDealt: 100,
          defenderDamageDealt: 0,
          attackerShipsDestroyed: [],
          defenderShipsDestroyed: [],
        },
      ],
    });

    await applyCombatPenalties([battle], [...players, thirdParty], new Map(), new Map(), 1);

    expect(await DiplomaticStatesRepo.getStanding(1, 3)).toBe(3);
  });

  it('does not apply joint-attack bonus for surrender encounters', async () => {
    const players = await PlayersRepo.getAll();
    const thirdParty = { ...players[0], id: 3 } as Player;
    await DiplomaticStatesRepo.modifyStanding(3, 2, -50);

    const battle = makeSpaceBattle({
      attackerOwnerId: 2,
      defenderOwnerId: 1,
      winnerOwnerId: 1,
      rounds: [],
      surrenderedShips: [
        {
          shipId: 10,
          shipName: 'Colony Ship',
          previousOwnerId: 2,
          newOwnerId: 1,
          ppCost: 100,
        },
      ],
    });

    await applyCombatPenalties(
      [battle],
      [...players, thirdParty],
      new Map(),
      new Map([
        [1, 50],
        [2, 50],
      ]),
      1
    );

    expect(await DiplomaticStatesRepo.getStanding(2, 3)).toBe(0);
    expect(await DiplomaticStatesRepo.getStanding(1, 3)).toBe(0);
  });

  it('halves loss penalties during war but not surrender gifts', async () => {
    const players = await PlayersRepo.getAll();
    const battle = makeSpaceBattle({
      attackerOwnerId: 2,
      defenderOwnerId: 1,
      winnerOwnerId: 1,
      rounds: [],
      surrenderedShips: [
        {
          shipId: 10,
          shipName: 'Colony Ship',
          previousOwnerId: 2,
          newOwnerId: 1,
          ppCost: 100,
        },
      ],
      destroyedUnarmedShips: [{ shipId: 11, shipName: 'Scout' }],
    });
    const treatyMap = new Map([['1:2', 'war' as const]]);

    await applyCombatPenalties(
      [battle],
      players,
      treatyMap,
      new Map([
        [1, 50],
        [2, 50],
      ]),
      1
    );

    // Destroyed ship penalty 8 * 0.5 = 4; gift unchanged: +8
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(-4);
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(8);
  });
});
