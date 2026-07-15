import { describe, it, expect } from 'vitest';
import { syncSelectedPlanet } from '../planetSync.js';
import type { PlanetWithStats } from '@mooo/shared';

// ── Fixtures ──────────────────────────────────────────────────────────────────

const STATS = {
  useable_industry: 50,
  max_industry: 100,
  current_gdp: 500,
  clean_eco_cost: 10,
  bonus: { industry: 0, research: 0, pop_growth: 0 },
};

function planet(
  id: number,
  population: number,
  extra: Partial<PlanetWithStats> = {}
): PlanetWithStats {
  return {
    id,
    star_id: 1,
    name: `Planet ${id}`,
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 9.6,
    owner_id: 1,
    industry: 50,
    population,
    defense: 0,
    pollution: 0,
    focus: 'industryResources',
    lockedSliders: '',
    shipResources: 0,
    defenseResources: 0,
    industryResources: 100,
    ecoResources: 0,
    researchResources: 0,
    stats: STATS,
    ...extra,
  };
}

// ── syncSelectedPlanet ────────────────────────────────────────────────────────

describe('syncSelectedPlanet', () => {
  it('returns null when selectedPlanet is null', () => {
    const starPlanets = [planet(1, 5)];
    expect(syncSelectedPlanet(starPlanets, null)).toBeNull();
  });

  it('returns the original selectedPlanet when starPlanets is empty', () => {
    const selected = planet(1, 5);
    expect(syncSelectedPlanet([], selected)).toBe(selected);
  });

  it('returns the fresh planet object from starPlanets when id matches', () => {
    const stale = planet(1, 5);
    const fresh = planet(1, 7); // same id, updated population after end turn
    const result = syncSelectedPlanet([fresh], stale);
    expect(result).toBe(fresh);
    expect(result!.population).toBe(7);
  });

  it('does not return stale data after end turn (regression)', () => {
    // Before end turn: planet has population 5
    const beforeTurn = planet(1, 5, { industryResources: 80, ecoResources: 20 });

    // After end turn: server returns updated planet with new population and slider values
    const afterTurn = planet(1, 6, { industryResources: 60, ecoResources: 40 });

    const result = syncSelectedPlanet([afterTurn], beforeTurn);

    expect(result).not.toBe(beforeTurn);
    expect(result!.population).toBe(6);
    expect(result!.industryResources).toBe(60);
    expect(result!.ecoResources).toBe(40);
  });

  it('returns the original selectedPlanet when its id is not in starPlanets', () => {
    // selectedPlanet is from a different star system — should not be cleared
    const selected = planet(99, 5);
    const others = [planet(1, 5), planet(2, 3)];
    const result = syncSelectedPlanet(others, selected);
    expect(result).toBe(selected);
  });

  it('picks the correct planet when starPlanets contains multiple entries', () => {
    const selected = planet(2, 3);
    const freshP1 = planet(1, 5);
    const freshP2 = planet(2, 4); // updated
    const freshP3 = planet(3, 2);
    const result = syncSelectedPlanet([freshP1, freshP2, freshP3], selected);
    expect(result).toBe(freshP2);
    expect(result!.population).toBe(4);
  });
});
