import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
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

async function unsetOwnerForPlayer(playerId: number) {
  await currentPool.execute('UPDATE planets SET owner_id = NULL WHERE owner_id = ?', [playerId]);
}

async function seedPlayersAndPlanets(count: number) {
  await PlayersRepo.createPlayers(count);
  for (let i = 0; i < count; i++) {
    const [star] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: `Star-${i + 1}`,
        x: 0.1 + i * 0.2,
        y: 0.1 + i * 0.2,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    await PlanetsRepo.insertMany([
      {
        star_id: star.id,
        name: `Planet-${i + 1}`,
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: i + 1,
        population: 2,
        industry: 50,
        troops: 0,
      },
    ]);
  }
}

describe('checkVictory', () => {
  beforeEach(() => {
    currentPool = createTestDb();
  });

  afterEach(async () => {
    currentPool.close();
  });

  it('returns no victory when no players exist', async () => {
    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(false);
    expect(result.winnerId).toBeNull();
    expect(result.victoryType).toBeNull();
  });

  it('awards victory to sole player with planets (conquest)', async () => {
    await seedPlayersAndPlanets(3);
    await unsetOwnerForPlayer(2);
    await unsetOwnerForPlayer(3);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(true);
    expect(result.winnerId).toBe(1);
    expect(result.victoryType).toBe('conquest');
  });

  it('awards diplomacy victory when player has alliance with all opponents', async () => {
    await seedPlayersAndPlanets(3);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await TreatiesRepo.createOrReplace(1, 3, 'alliance', 1, 1);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(true);
    expect(result.winnerId).toBe(1);
    expect(result.victoryType).toBe('diplomacy');
  });

  it('does not award diplomacy victory when any alliance is missing', async () => {
    await seedPlayersAndPlanets(3);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await TreatiesRepo.createOrReplace(1, 3, 'mutual_defense', 1, 1);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(false);
    expect(result.winnerId).toBeNull();
    expect(result.victoryType).toBeNull();
  });

  it('does not award diplomacy victory when treaty is not alliance', async () => {
    await seedPlayersAndPlanets(3);
    await TreatiesRepo.createOrReplace(1, 2, 'mutual_defense', 1, 1);
    await TreatiesRepo.createOrReplace(1, 3, 'mutual_defense', 1, 1);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(false);
    expect(result.winnerId).toBeNull();
  });

  it('awards diplomacy victory when remaining opponents are allied and others eliminated', async () => {
    await seedPlayersAndPlanets(3);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await TreatiesRepo.createOrReplace(1, 3, 'war', 1, 1);
    await unsetOwnerForPlayer(3);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(true);
    expect(result.winnerId).toBe(1);
    expect(result.victoryType).toBe('diplomacy');
  });

  it('does not award diplomacy victory if a surviving opponent is not allied', async () => {
    await seedPlayersAndPlanets(4);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await unsetOwnerForPlayer(4);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(false);
    expect(result.winnerId).toBeNull();
  });

  it('does not award victory to an eliminated player with surviving allies', async () => {
    await seedPlayersAndPlanets(3);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await TreatiesRepo.createOrReplace(1, 3, 'alliance', 1, 1);
    await unsetOwnerForPlayer(1);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(false);
    expect(result.eliminatedPlayerIds).toEqual([1]);
  });

  it('does not award victory when all players are eliminated', async () => {
    await seedPlayersAndPlanets(2);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await unsetOwnerForPlayer(1);
    await unsetOwnerForPlayer(2);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(false);
    expect(result.winnerId).toBeNull();
  });

  it('awards conquest when the sole survivor was allied with only some opponents', async () => {
    await seedPlayersAndPlanets(3);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await unsetOwnerForPlayer(2);
    await unsetOwnerForPlayer(3);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(true);
    expect(result.winnerId).toBe(1);
    expect(result.victoryType).toBe('conquest');
  });

  it('diplomacy takes priority over conquest when both trigger', async () => {
    await seedPlayersAndPlanets(3);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await TreatiesRepo.createOrReplace(1, 3, 'alliance', 1, 1);
    await unsetOwnerForPlayer(2);
    await unsetOwnerForPlayer(3);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(true);
    expect(result.winnerId).toBe(1);
    expect(result.victoryType).toBe('diplomacy');
  });

  it('awards diplomacy victory with 4 players all allied', async () => {
    await seedPlayersAndPlanets(4);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await TreatiesRepo.createOrReplace(1, 3, 'alliance', 1, 1);
    await TreatiesRepo.createOrReplace(1, 4, 'alliance', 1, 1);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(true);
    expect(result.winnerId).toBe(1);
    expect(result.victoryType).toBe('diplomacy');
  });

  it('does not award diplomacy victory to second player if only first has all alliances', async () => {
    await seedPlayersAndPlanets(3);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await TreatiesRepo.createOrReplace(1, 3, 'alliance', 1, 1);
    await TreatiesRepo.createOrReplace(2, 3, 'peace', 1, 1);

    const { checkVictory } = await import('../services/checkVictory.js');
    const result = await checkVictory();

    expect(result.gameOver).toBe(true);
    expect(result.winnerId).toBe(1);
    expect(result.victoryType).toBe('diplomacy');
  });

  it('correctly updates player statuses in DB', async () => {
    await seedPlayersAndPlanets(3);
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await unsetOwnerForPlayer(3);

    const { checkVictory } = await import('../services/checkVictory.js');
    const first = await checkVictory();
    const second = await checkVictory();

    const players = await PlayersRepo.getAll();
    const statusById = new Map(players.map((p) => [p.id, p.status]));

    expect(second).toEqual(first);
    expect(first.victoryType).toBe('diplomacy');
    expect(statusById.get(1)).toBe('winner');
    expect(statusById.get(2)).toBe('active');
    expect(statusById.get(3)).toBe('eliminated');
  });
});
