/**
 * Tests for setPlanetSliders service.
 *
 * Covers validation, ownership checks, invalid sums, and success paths.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { setPlanetSliders } from '../services/setPlanetSliders.js';
import { PlanetsRepo, PlayersRepo } from './integrationFixtures.js';

// -------------------------------------------------------------------
// Shared mutable pool — reassigned in beforeEach
// -------------------------------------------------------------------
let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

describe('setPlanetSliders service', () => {
  beforeEach(async () => {
    currentPool = createTestDb();
  });

  afterEach(async () => {
    await currentPool.close();
  });

  it('rejects non-existent planet', async () => {
    const result = await setPlanetSliders(1, 99999, {
      shipResources: 20,
      defenseResources: 20,
      industryResources: 20,
      ecoResources: 20,
      researchResources: 20,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.message).toContain('99999 not found');
    }
  });

  it('rejects when planet does not belong to player', async () => {
    await PlayersRepo.createPlayers(2);

    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: 1,
        name: 'TestPlanet',
        environment: 'standard',
        size: 'medium',
        special: 'none',
        troops: 0,
        max_pop: 10,
        owner_id: 2,
        population: 0,
        industry: 0,
      },
    ]);

    const result = await setPlanetSliders(1, planet.id, {
      shipResources: 20,
      defenseResources: 20,
      industryResources: 20,
      ecoResources: 20,
      researchResources: 20,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.message).toContain('does not belong to player');
    }
  });

  it('rejects when slider sum does not equal 100', async () => {
    await PlayersRepo.createPlayers(1);

    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: 1,
        name: 'TestPlanet',
        environment: 'standard',
        size: 'medium',
        special: 'none',
        troops: 0,
        max_pop: 10,
        owner_id: 1,
        population: 0,
        industry: 0,
      },
    ]);

    const result = await setPlanetSliders(1, planet.id, {
      shipResources: 20,
      defenseResources: 20,
      industryResources: 20,
      ecoResources: 20,
      researchResources: 15,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(400);
    }
  });

  it('rejects when any slider value is negative', async () => {
    await PlayersRepo.createPlayers(1);

    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: 1,
        name: 'TestPlanet',
        environment: 'standard',
        size: 'medium',
        special: 'none',
        troops: 0,
        max_pop: 10,
        owner_id: 1,
        population: 0,
        industry: 0,
      },
    ]);

    const result = await setPlanetSliders(1, planet.id, {
      shipResources: -10,
      defenseResources: 30,
      industryResources: 30,
      ecoResources: 30,
      researchResources: 40,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(400);
    }
  });

  it('rejects when any slider value exceeds 100', async () => {
    await PlayersRepo.createPlayers(1);

    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: 1,
        name: 'TestPlanet',
        environment: 'standard',
        size: 'medium',
        special: 'none',
        troops: 0,
        max_pop: 10,
        owner_id: 1,
        population: 0,
        industry: 0,
      },
    ]);

    const result = await setPlanetSliders(1, planet.id, {
      shipResources: 101,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: -1,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(400);
    }
  });

  it('succeeds with valid slider values summing to 100', async () => {
    await PlayersRepo.createPlayers(1);

    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: 1,
        name: 'TestPlanet',
        environment: 'standard',
        size: 'medium',
        special: 'none',
        troops: 0,
        max_pop: 10,
        owner_id: 1,
        population: 0,
        industry: 0,
      },
    ]);

    const result = await setPlanetSliders(1, planet.id, {
      shipResources: 30,
      defenseResources: 10,
      industryResources: 20,
      ecoResources: 20,
      researchResources: 20,
    });

    expect(result.ok).toBe(true);

    // Verify values were persisted
    const updatedPlanet = await PlanetsRepo.getById(planet.id);
    expect(updatedPlanet).not.toBeNull();
    expect(updatedPlanet!.shipResources).toBe(30);
    expect(updatedPlanet!.defenseResources).toBe(10);
    expect(updatedPlanet!.industryResources).toBe(20);
    expect(updatedPlanet!.ecoResources).toBe(20);
    expect(updatedPlanet!.researchResources).toBe(20);
    // focus is unchanged from its default value (industryResources)
  });

  it('succeeds with all resources on eco', async () => {
    await PlayersRepo.createPlayers(1);

    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: 1,
        name: 'TestPlanet',
        environment: 'standard',
        size: 'medium',
        special: 'none',
        troops: 0,
        max_pop: 10,
        owner_id: 1,
        population: 0,
        industry: 0,
      },
    ]);

    const result = await setPlanetSliders(1, planet.id, {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 100,
      researchResources: 0,
    });

    expect(result.ok).toBe(true);

    const updatedPlanet = await PlanetsRepo.getById(planet.id);
    expect(updatedPlanet!.ecoResources).toBe(100);
    expect(updatedPlanet!.shipResources).toBe(0);
    expect(updatedPlanet!.defenseResources).toBe(0);
    expect(updatedPlanet!.industryResources).toBe(0);
    expect(updatedPlanet!.researchResources).toBe(0);
  });

  it('succeeds with all resources on ship', async () => {
    await PlayersRepo.createPlayers(1);

    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: 1,
        name: 'TestPlanet',
        environment: 'standard',
        size: 'medium',
        special: 'none',
        troops: 0,
        max_pop: 10,
        owner_id: 1,
        population: 0,
        industry: 0,
      },
    ]);

    const result = await setPlanetSliders(1, planet.id, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    expect(result.ok).toBe(true);

    const updatedPlanet = await PlanetsRepo.getById(planet.id);
    expect(updatedPlanet!.shipResources).toBe(100);
  });

  it('succeeds with all resources on defense', async () => {
    await PlayersRepo.createPlayers(1);

    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: 1,
        name: 'TestPlanet',
        environment: 'standard',
        size: 'medium',
        special: 'none',
        troops: 0,
        max_pop: 10,
        owner_id: 1,
        population: 0,
        industry: 0,
      },
    ]);

    const result = await setPlanetSliders(1, planet.id, {
      shipResources: 0,
      defenseResources: 100,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    expect(result.ok).toBe(true);

    const updatedPlanet = await PlanetsRepo.getById(planet.id);
    expect(updatedPlanet!.defenseResources).toBe(100);
  });

  it('succeeds with all resources on industry', async () => {
    await PlayersRepo.createPlayers(1);

    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: 1,
        name: 'TestPlanet',
        environment: 'standard',
        size: 'medium',
        special: 'none',
        troops: 0,
        max_pop: 10,
        owner_id: 1,
        population: 0,
        industry: 0,
      },
    ]);

    const result = await setPlanetSliders(1, planet.id, {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 100,
      ecoResources: 0,
      researchResources: 0,
    });

    expect(result.ok).toBe(true);

    const updatedPlanet = await PlanetsRepo.getById(planet.id);
    expect(updatedPlanet!.industryResources).toBe(100);
  });

  it('persists an explicit focus slider with the allocation', async () => {
    await PlayersRepo.createPlayers(1);
    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: 1,
        name: 'TestPlanet',
        environment: 'standard',
        size: 'medium',
        special: 'none',
        troops: 0,
        max_pop: 10,
        owner_id: 1,
        population: 0,
        industry: 0,
      },
    ]);

    const result = await setPlanetSliders(
      1,
      planet.id,
      {
        shipResources: 20,
        defenseResources: 20,
        industryResources: 20,
        ecoResources: 20,
        researchResources: 20,
      },
      'researchResources'
    );
    expect(result.ok).toBe(true);
    const updated = await PlanetsRepo.getById(planet.id);
    expect(updated?.focus).toBe('researchResources');
  });

  it('rejects an invalid focus slider', async () => {
    await PlayersRepo.createPlayers(1);
    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: 1,
        name: 'TestPlanet',
        environment: 'standard',
        size: 'medium',
        special: 'none',
        troops: 0,
        max_pop: 10,
        owner_id: 1,
        population: 0,
        industry: 0,
      },
    ]);
    const result = await setPlanetSliders(
      1,
      planet.id,
      {
        shipResources: 20,
        defenseResources: 20,
        industryResources: 20,
        ecoResources: 20,
        researchResources: 20,
      },
      'not_a_slider'
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });
});
