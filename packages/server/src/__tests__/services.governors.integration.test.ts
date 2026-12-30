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
import { buildGameStateResponse } from '../services/gameState.js';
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

describe('immediate governor application', () => {
  beforeEach(async () => {
    currentPool = createTestDb();
    await seedMinimalGame();
    await pool.execute('UPDATE players SET governors_enabled = 1 WHERE id = 1');
  });

  afterEach(async () => {
    await currentPool.close();
  });

  it('persists research governor sliders and updates research output immediately', async () => {
    await pool.execute(
      'UPDATE planets SET population = 8, max_pop = 9.6, researchResources = 0, industryResources = 100, ecoResources = 0 WHERE id = 1'
    );
    await pool.execute(
      'UPDATE player_research_allocation SET research_pct = 100 WHERE player_id = 1'
    );

    expect((await storeUserInput(1, { planets: { 1: { governor: 'research' } } })).ok).toBe(true);
    const planet = await PlanetsRepo.getById(1);
    expect(planet!.researchResources).toBeGreaterThan(0);
    expect(planet!.researchResources + planet!.ecoResources).toBeCloseTo(100);

    const state = await buildGameStateResponse(1);
    expect(state.research.researchPerTurn).toBeGreaterThan(0);
  });

  it('persists ship governor sliders immediately at max industry', async () => {
    await pool.execute(
      'UPDATE planets SET max_pop = 9.6, industry = 100, industryResources = 100, ecoResources = 0, shipResources = 0 WHERE id = 1'
    );

    expect((await storeUserInput(1, { planets: { 1: { governor: 'ship' } } })).ok).toBe(true);
    const planet = await PlanetsRepo.getById(1);
    expect(planet!.shipResources).toBeGreaterThan(0);
    expect(planet!.industryResources).toBe(0);
  });

  it('applies inherited empire and system governors but preserves explicit overrides', async () => {
    await pool.execute(
      'UPDATE planets SET max_pop = 9.6, industry = 100, industryResources = 100, ecoResources = 0, shipResources = 0 WHERE id = 1'
    );

    expect((await storeUserInput(1, { players: { 1: { empire_governor: 'ship' } } })).ok).toBe(
      true
    );
    expect((await PlanetsRepo.getById(1))!.shipResources).toBeGreaterThan(0);

    expect((await storeUserInput(1, { planets: { 1: { governor: 'none' } } })).ok).toBe(true);
    const afterNone = await PlanetsRepo.getById(1);

    expect((await storeUserInput(1, { stars: { 1: { governor: 'research' } } })).ok).toBe(true);
    const afterStar = await PlanetsRepo.getById(1);
    expect(afterStar!.researchResources).toBe(afterNone!.researchResources);
    expect(afterStar!.shipResources).toBe(afterNone!.shipResources);
  });

  it('preserves the last persisted sliders when switching to manual', async () => {
    await pool.execute(
      'UPDATE planets SET max_pop = 9.6, population = 8, researchResources = 0, industryResources = 100, ecoResources = 0 WHERE id = 1'
    );
    expect((await storeUserInput(1, { planets: { 1: { governor: 'research' } } })).ok).toBe(true);
    const governed = await PlanetsRepo.getById(1);

    expect((await storeUserInput(1, { planets: { 1: { governor: 'none' } } })).ok).toBe(true);
    const manual = await PlanetsRepo.getById(1);
    expect(manual!.researchResources).toBe(governed!.researchResources);
    expect(manual!.ecoResources).toBe(governed!.ecoResources);
  });

  it('freezes the effective governor allocation when switching to manual after state changed', async () => {
    await pool.execute(
      'UPDATE planets SET max_pop = 9.6, industry = 100, industryResources = 100, ecoResources = 0, shipResources = 0 WHERE id = 1'
    );
    expect((await storeUserInput(1, { planets: { 1: { governor: 'ship' } } })).ok).toBe(true);
    await pool.execute(
      "UPDATE planets SET industryResources = 100, shipResources = 0, focus = 'industryResources' WHERE id = 1"
    );

    expect((await storeUserInput(1, { planets: { 1: { governor: 'none' } } })).ok).toBe(true);
    const manual = await PlanetsRepo.getById(1);
    expect(manual!.shipResources).toBeGreaterThan(0);
    expect(manual!.industryResources).toBe(0);
    expect(manual!.focus).toBe('shipResources');
  });

  it('returns effective governor allocations in game state before the next turn', async () => {
    await pool.execute(
      'UPDATE planets SET max_pop = 9.6, industry = 100, industryResources = 100, ecoResources = 0, shipResources = 0 WHERE id = 1'
    );
    expect((await storeUserInput(1, { planets: { 1: { governor: 'ship' } } })).ok).toBe(true);
    await pool.execute(
      'UPDATE planets SET industryResources = 100, shipResources = 0 WHERE id = 1'
    );

    const state = await buildGameStateResponse(1);
    const planet = state.planets.owned['1'];
    expect(planet.shipResources).toBeGreaterThan(0);
    expect(planet.industryResources).toBe(0);
  });
});

describe('defense governor integration', () => {
  beforeEach(async () => {
    currentPool = createTestDb();
    await seedMinimalGame();
    await pool.execute('UPDATE players SET governors_enabled = 1 WHERE id = 1');
    await pool.execute(
      'UPDATE planets SET max_pop = 9.6, industry = 100, defense = 0, defenseResources = 0, shipResources = 0, industryResources = 100, ecoResources = 0 WHERE id = 1'
    );
  });

  afterEach(async () => {
    await currentPool.close();
  });

  it('immediately converts resources to defense until the target is reached', async () => {
    expect(
      (
        await storeUserInput(1, {
          planets: { 1: { governor: 'defense', governor_defense_target: 5 } },
        })
      ).ok
    ).toBe(true);
    const building = await PlanetsRepo.getById(1);
    expect(building!.defenseResources).toBeGreaterThan(0);
    expect(building!.shipResources).toBe(0);

    expect((await storeUserInput(1, { planets: { 1: { governor_defense_target: 0 } } })).ok).toBe(
      true
    );
    const shipFallback = await PlanetsRepo.getById(1);
    expect(shipFallback!.defenseResources).toBe(0);
    expect(shipFallback!.shipResources).toBeGreaterThan(0);
  });

  it('uses inherited system defense targets and rejects invalid targets', async () => {
    expect(
      (
        await storeUserInput(1, {
          stars: { 1: { governor: 'defense', governor_defense_target: 3 } },
        })
      ).ok
    ).toBe(true);
    const planet = await PlanetsRepo.getById(1);
    expect(planet!.defenseResources).toBeGreaterThan(0);
    expect(planet!.shipResources).toBe(0);

    const invalid = await storeUserInput(1, {
      planets: { 1: { governor_defense_target: -1 } },
    });
    expect(invalid.ok).toBe(false);
  });
});
