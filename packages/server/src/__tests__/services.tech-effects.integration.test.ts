import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb } from './testDb.js';
import { seedMinimalGame, PlayersRepo } from './integrationFixtures.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { grantTechToPlayer, grantTechsToPlayer } from '../services/techEffects.js';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

describe('tech grant service', () => {
  beforeEach(async () => {
    currentPool = createTestDb();
    await seedMinimalGame();
  });

  afterEach(() => {
    currentPool.close();
  });

  it('records multiply techs without mutating the persisted base stat', async () => {
    const techs = await TechRepo.getAll();
    const computing = techs.find((t) => t.name === 'Computing')!;
    expect(computing.operation).toBe('multiply');
    const before = (await PlayersRepo.getById(1))!;

    await grantTechToPlayer(1, computing);

    const after = (await PlayersRepo.getById(1))!;
    expect(after.research).toBe(before.research);
    expect(await PlayerTechsRepo.getPlayerTechs(1)).toContain(computing.id);
  });

  it('applies set and append effects once when granted repeatedly', async () => {
    const techs = await TechRepo.getAll();
    const governorTech = techs.find((t) => t.name === 'Administrative Governors')!;
    const appendTech = techs.find((t) => t.name === 'Colony: Minimal World')!;
    const before = (await PlayersRepo.getById(1))!;

    await grantTechsToPlayer(1, [governorTech, appendTech]);
    await grantTechsToPlayer(1, [governorTech, appendTech]);

    const after = (await PlayersRepo.getById(1))!;
    expect(after.governors_enabled).toBe(1);
    expect(after.colonizable_env).toContain('minimal');
    expect(after.colonizable_env.filter((env) => env === 'minimal')).toHaveLength(1);
    expect(after.colonizable_env).not.toEqual(before.colonizable_env);
  });
});
