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

import { pool } from '../db/connection.js';
import { PlanetsRepo, seedMinimalGame } from './integrationFixtures.js';
import { storeUserInput } from '../services/userInput.js';
import { computeGovernorAllocation, resolveEffectiveGovernor } from '@mooo/shared';
import type { Player } from '@mooo/shared';

describe('governor assignment service', () => {
  beforeEach(async () => {
    currentPool = createTestDb();
    await seedMinimalGame();
  });

  afterEach(async () => {
    await currentPool.close();
  });

  it('rejects selecting a governor before Sociology level 6', async () => {
    const result = await storeUserInput(1, {
      planets: { 1: { governor: 'ship' } },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });

  it('allows planet, system, and empire governor assignments after unlock', async () => {
    await pool.execute('UPDATE players SET governors_enabled = 1 WHERE id = 1');

    expect((await storeUserInput(1, { planets: { 1: { governor: 'ship' } } })).ok).toBe(true);
    expect((await storeUserInput(1, { stars: { 1: { governor: 'research' } } })).ok).toBe(true);
    expect((await storeUserInput(1, { players: { 1: { empire_governor: 'terraform' } } })).ok).toBe(
      true
    );

    const planet = await PlanetsRepo.getById(1);
    expect(planet?.governor).toBe('ship');
  });

  it('rejects invalid values and system assignments outside owned systems', async () => {
    await pool.execute('UPDATE players SET governors_enabled = 1 WHERE id = 1');

    const invalid = await storeUserInput(1, { planets: { 1: { governor: 'invalid' } } });
    expect(invalid.ok).toBe(false);

    const notOwned = await storeUserInput(1, { stars: { 2: { governor: 'ship' } } });
    expect(notOwned.ok).toBe(false);

    const invalidEmpire = await storeUserInput(1, {
      players: { 1: { empire_governor: 'inherit' } },
    });
    expect(invalidEmpire.ok).toBe(false);
  });

  it('resolves inherited governors using planet, system, and empire values', async () => {
    const player = {
      empire_governor: 'terraform',
      governors_enabled: 1,
    } as Player;
    const planet = (await PlanetsRepo.getById(1))!;

    expect(resolveEffectiveGovernor({ governor: 'inherit' }, { governor: 'inherit' }, player)).toBe(
      'terraform'
    );
    expect(
      resolveEffectiveGovernor({ governor: 'inherit' }, { governor: 'none' }, player)
    ).toBeNull();
    expect(
      computeGovernorAllocation(
        { ...planet, governor: 'research', population: 1, max_pop: 10 },
        player,
        []
      )?.sliders.ecoResources
    ).toBe(100);
  });
});
