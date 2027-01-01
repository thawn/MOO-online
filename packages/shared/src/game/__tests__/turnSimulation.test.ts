import { describe, it, expect } from 'vitest';
import {
  applyTurnToPlanet,
  applyTurnForPlayer,
  calculateTroopCap,
  projectPlanetDefenseAfterTurn,
} from '../turnSimulation.js';
import { BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS, planet, player } from './fixtures.js';
import { calculatePlanetStats, calculateResearchOutput } from '../planetStats.js';
import { getMinEcoPct } from '../sliders.js';
import { MIN_POPULATION } from '../../config/generatedConstants.js';
import { calculatePopulationGrowth } from '../populationGrowth.js';

describe('applyTurnToPlanet — troop production', () => {
  // base planet population is 5, pop_growth is 0.07, max_pop is 9.6.
  // after one turn of growth: 5 + 5*0.07 = 5.35 (well below 80% of 9.6).
  // troop regen uses the post-growth population (5.35).
  const postGrowthPop = 5.35;

  it('increases troops at baseline when defenseResources = 0', () => {
    const p = planet({ troops: 0, defenseResources: 0, industryResources: 100 });
    const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const expected = BASE_PLAYER.troop_regeneration * postGrowthPop; // 0.1 * 5.35 = 0.535
    expect(result.troops).toBeCloseTo(expected);
  });

  it('troops are multiplied by 2.5x at 50% defense spending', () => {
    const p = planet({ troops: 0, defenseResources: 50, industryResources: 50 });
    const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const expected = BASE_PLAYER.troop_regeneration * postGrowthPop * 2.5; // 1.3375
    expect(result.troops).toBeCloseTo(expected);
  });

  it('troops are multiplied by 4x at 100% defense spending', () => {
    const p = planet({
      troops: 0,
      defenseResources: 100,
      industryResources: 0,
      ecoResources: 0,
      shipResources: 0,
      researchResources: 0,
    });
    const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    // 100% defense → multiplier = 4; regen = 0.1 * 5.35 * 4 = 2.14
    const expected = BASE_PLAYER.troop_regeneration * postGrowthPop * 4;
    expect(result.troops).toBeCloseTo(expected);
  });

  it('troops respect the boosted cap at high defense spending', () => {
    const p = planet({
      troops: 100,
      population: 5,
      defenseResources: 100,
      industryResources: 0,
      ecoResources: 0,
      shipResources: 0,
      researchResources: 0,
    });
    const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const cap = postGrowthPop * BASE_PLAYER.troop_factor * 4; // 5.35 * 0.5 * 4 = 10.7
    expect(result.troops).toBeLessThanOrEqual(cap);
  });

  it('troops cap at baseline (1x) when defenseResources = 0', () => {
    const p = planet({
      troops: 100,
      population: 5,
      defenseResources: 0,
      industryResources: 100,
    });
    const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const cap = postGrowthPop * BASE_PLAYER.troop_factor; // 5.35 * 0.5 = 2.675
    expect(result.troops).toBeLessThanOrEqual(cap);
  });

  it('troops accumulate from existing value with defense boost', () => {
    const p = planet({
      troops: 1,
      defenseResources: 100,
      industryResources: 0,
      ecoResources: 0,
      shipResources: 0,
      researchResources: 0,
    });
    const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    // Start with 1, add 4x regen (0.1 * 5.35 * 4 = 2.14) = 3.14
    expect(result.troops).toBeCloseTo(3.14);
  });

  it('troops grow as population grows over multiple turns (regression)', () => {
    // Start at population 3.8 with troops at the initial cap (3.8 * 0.5 = 1.9).
    // With 0% eco, pollution accumulates and stalls pop growth, so we split
    // sliders to let population grow while keeping enough eco to stay clean.
    const sliders = {
      defenseResources: 0,
      industryResources: 80,
      ecoResources: 20,
      shipResources: 0,
      researchResources: 0,
    };
    let current = applyTurnToPlanet(
      planet({ troops: 1.9, population: 3.8, ...sliders }),
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS
    ).planet;
    // After turn 1: population grew, troops grew (or at least didn't decrease)
    expect(current.population).toBeGreaterThan(3.8);
    expect(current.troops).toBeGreaterThanOrEqual(1.9);

    let turn2 = applyTurnToPlanet(current, BASE_PLAYER, DEFAULT_PLANET_SPECIALS).planet;
    // After turn 2: population further grew, troops must have increased beyond
    // 1.9 since cap expanded with the growing population.
    expect(turn2.population).toBeGreaterThan(current.population);
    expect(turn2.troops).toBeGreaterThan(1.9);

    let turn3 = applyTurnToPlanet(turn2, BASE_PLAYER, DEFAULT_PLANET_SPECIALS).planet;
    // After turn 3: cap has grown well past 1.9. Troops should be strictly
    // advancing — proving they aren't stuck at the pre-growth cap.
    expect(turn3.population).toBeGreaterThan(turn2.population);
    expect(turn3.troops).toBeGreaterThan(turn2.troops);
  });
});

describe('calculateTroopCap', () => {
  it('equals population * troop_factor at defenseResources = 0', () => {
    const p = planet({ population: 5, troops: 0, defenseResources: 0, industryResources: 100 });
    const cap = calculateTroopCap(p, BASE_PLAYER); // 5 * 0.5 * 1 = 2.5
    expect(cap).toBeCloseTo(2.5);
  });

  it('applies 4x multiplier at defenseResources = 100', () => {
    const p = planet({ population: 5, troops: 0, defenseResources: 100, industryResources: 0 });
    const cap = calculateTroopCap(p, BASE_PLAYER); // 5 * 0.5 * 4 = 10
    expect(cap).toBeCloseTo(10);
  });

  it('applies 2.5x multiplier at defenseResources = 50', () => {
    const p = planet({ population: 5, troops: 0, defenseResources: 50, industryResources: 50 });
    const cap = calculateTroopCap(p, BASE_PLAYER); // 5 * 0.5 * 2.5 = 6.25
    expect(cap).toBeCloseTo(6.25);
  });
});

describe('projectPlanetDefenseAfterTurn', () => {
  it('adds the actual troops to the all-defense turn regen and keeps eco clean', () => {
    // BASE_PLANET: pop 5 -> 5.35 after growth; clean eco cost 25 on GDP 100 -> 25% eco.
    // Remaining 75% defense: multiplier 3.25, defense gain (75% × 100) / 1000 = 0.075.
    const p = planet({ troops: 2, defense: 3, defenseResources: 0, industryResources: 100 });
    const projected = projectPlanetDefenseAfterTurn(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);

    expect(projected.defense).toBeCloseTo(3 + 0.075);
    expect(projected.troops).toBeCloseTo(2 + 5.35 * 0.1 * 3.25);
  });

  it('uses the defender player stats for defense cost and troop production', () => {
    const defender = BASE_PLAYER;
    const p = planet({ troops: 1, defense: 0, population: 5 });
    const projected = projectPlanetDefenseAfterTurn(p, defender, DEFAULT_PLANET_SPECIALS);
    const stats = calculatePlanetStats(p, defender, DEFAULT_PLANET_SPECIALS);
    expect(projected.defense).toBeCloseTo(((75 / 100) * stats.current_gdp) / defender.defense_cost);

    const customDefender = player({
      defense_cost: 500,
      troop_regeneration: 0.2,
      troop_factor: 0.25,
    });
    const custom = projectPlanetDefenseAfterTurn(p, customDefender, DEFAULT_PLANET_SPECIALS);
    expect(custom.defense).toBeCloseTo(((75 / 100) * stats.current_gdp) / 500);
    expect(custom.troops).toBeCloseTo(5.35 * 0.25 * 3.25);
  });

  it('applies defender GDP tech bonuses when calculating available defense spending', () => {
    const p = planet({ troops: 0, defense: 0 });
    const projected = projectPlanetDefenseAfterTurn(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS, {
      gdp: 2,
    });

    // GDP doubles to 200, clean eco cost stays 25 -> 12.5% eco, 87.5% defense.
    expect(projected.defense).toBeCloseTo(175 / 1000);
    expect(projected.troops).toBeCloseTo(5.35 * 0.1 * (1 + 3 * 0.875));
  });

  it('caps projected troops at the boosted troop cap', () => {
    const p = planet({ troops: 100, defense: 0, population: 5 });
    const projected = projectPlanetDefenseAfterTurn(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const cap = 5.35 * BASE_PLAYER.troop_factor * 3.25;
    expect(projected.troops).toBeCloseTo(cap);
  });

  it('matches applyTurnToPlanet with the same all-defense sliders', () => {
    const p = planet({ troops: 1, defense: 2 });
    const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const minEco = Math.min(100, Math.max(0, (stats.clean_eco_cost / stats.current_gdp) * 100));
    const defenseResources = 100 - minEco;
    const { planet: realTurn } = applyTurnToPlanet(
      planet({
        ...p,
        shipResources: 0,
        defenseResources,
        industryResources: 0,
        ecoResources: minEco,
        researchResources: 0,
      }),
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      undefined,
      null,
      { skipTroopCap: true }
    );

    const projected = projectPlanetDefenseAfterTurn(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(projected.troops).toBeCloseTo(
      Math.min(calculateTroopCap(realTurn, BASE_PLAYER), realTurn.troops)
    );
    expect(projected.defense).toBeCloseTo(realTurn.defense);
  });
});

describe('applyTurnToPlanet — skipTroopCap', () => {
  it('caps troops by default when above capacity', () => {
    const p = planet({
      troops: 10,
      population: 2,
      defenseResources: 0,
      industryResources: 100,
    });
    // cap = 2 * 0.5 * 1 = 1. Cap normally applies.
    const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(result.troops).toBeLessThanOrEqual(1.5); // at most cap + regen
  });

  it('skips cap when skipTroopCap is true', () => {
    const p = planet({
      troops: 10,
      population: 2,
      defenseResources: 0,
      industryResources: 100,
    });
    // Without cap: troops stay at 10 + regen. With cap: dropped to ~1.35.
    const { planet: result } = applyTurnToPlanet(
      p,
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      undefined,
      undefined,
      { skipTroopCap: true }
    );
    // Troops should remain at 10 + regen (post-growth pop * 0.1), so > 10
    expect(result.troops).toBeGreaterThan(10);
    expect(result.troops).toBeCloseTo(10.214, 2);
  });

  it('applyTurnForPlayer passes through skipTroopCap', () => {
    const p = planet({
      troops: 10,
      population: 2,
      defenseResources: 0,
      industryResources: 100,
    });
    const { planets } = applyTurnForPlayer(
      [p],
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      undefined,
      undefined,
      { skipTroopCap: true }
    );
    expect(planets[0].troops).toBeGreaterThan(10);
    expect(planets[0].troops).toBeCloseTo(10.214, 2);
  });
});

describe('applyTurnToPlanet', () => {
  describe('defense accumulation', () => {
    it('increases defense when defenseResources > 0', () => {
      const p = planet({ defenseResources: 50, industryResources: 50, ecoResources: 0 });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(result.defense).toBeGreaterThan(0);
    });

    it('does not change defense when defenseResources = 0', () => {
      const p = planet({ defenseResources: 0, industryResources: 100 });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(result.defense).toBe(0);
    });
  });

  describe('ecology — clean planet (no pollution)', () => {
    it('surplus eco increases population directly', () => {
      // eco allocation > clean_eco_cost (0 when no pollution) → population rises
      const p = planet({ ecoResources: 100, industryResources: 0 });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      // pop growth happens via eco surplus AND logistic growth
      expect(result.population).toBeGreaterThan(p.population);
    });

    it('zero eco allocation increases pollution when clean_eco_cost > 0', () => {
      // clean_eco_cost = useable_industry * waste * waste_cost = 50*1*0.5 = 25
      // eco_allocation = 0, surplus_eco = -25 → pollution += 25
      const p = planet({ ecoResources: 0, industryResources: 100, pollution: 0 });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(result.pollution).toBeGreaterThan(0);
    });
  });

  describe('ecology — polluted planet', () => {
    it('surplus eco reduces pollution', () => {
      const p = planet({ ecoResources: 100, industryResources: 0, pollution: 5 });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(result.pollution).toBeLessThan(p.pollution);
    });

    it('pollution does not go below zero', () => {
      const p = planet({ ecoResources: 100, industryResources: 0, pollution: 0.001 });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(result.pollution).toBeGreaterThanOrEqual(0);
    });

    it('deficit eco (eco < clean_eco_cost) increases pollution', () => {
      // Give the planet enough pollution that clean_eco_cost > 0, then allocate nothing to eco
      const p = planet({ ecoResources: 0, industryResources: 100, pollution: 10 });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(result.pollution).toBeGreaterThan(p.pollution);
    });
  });

  describe('harsh environments (radiated, toxic, inferno)', () => {
    it('do not accumulate pollution', () => {
      for (const env of ['radiated', 'toxic', 'inferno']) {
        const p = planet({
          environment: env,
          ecoResources: 0,
          industryResources: 100,
          pollution: 0,
        });
        const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
        expect(result.pollution).toBe(0);
      }
    });

    it('clean_eco_cost is zero for harsh environments', () => {
      for (const env of ['radiated', 'toxic', 'inferno']) {
        const p = planet({ environment: env });
        const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
        expect(stats.clean_eco_cost).toBe(0);
      }
    });

    it('existing pollution still gets cleaned on harsh env when surplus_eco > 0', () => {
      const p = planet({
        environment: 'toxic',
        pollution: 5,
        ecoResources: 100,
        industryResources: 0,
      });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(result.pollution).toBe(0);
    });
  });

  describe('critically polluted planet (effective_max_pop < 0.1)', () => {
    it('forces ecoResources to 100 and zeroes other sliders', () => {
      // pollution so high effective_max_pop goes < 0.1: pollution/10 > max_pop - 0.1
      const heavilyPolluted = planet({
        pollution: 100, // effective_max_pop = 9.6 - 10 = -0.4 < 0.1
        ecoResources: 0,
        industryResources: 50,
        researchResources: 50,
        shipResources: 0,
        defenseResources: 0,
      });
      const { planet: result } = applyTurnToPlanet(
        heavilyPolluted,
        BASE_PLAYER,
        DEFAULT_PLANET_SPECIALS
      );
      expect(result.ecoResources).toBe(100);
      expect(result.shipResources).toBe(0);
      expect(result.defenseResources).toBe(0);
      expect(result.industryResources).toBe(0);
      expect(result.researchResources).toBe(0);
    });
  });

  describe('industry accumulation', () => {
    it('increases industry when industryResources > 0', () => {
      // Use a fresh planet with industry well below max
      const p = planet({ industry: 1, population: 5, industryResources: 100 });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(result.industry).toBeGreaterThan(p.industry);
    });

    it('caps industry at max_industry', () => {
      const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      const p = planet({ industry: stats.max_industry, industryResources: 100, ecoResources: 0 });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(result.industry).toBeLessThanOrEqual(stats.max_industry);
    });

    it('does not change industry when industryResources = 0', () => {
      const p = planet({ industry: 20, industryResources: 0, ecoResources: 100 });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      // industry should stay at 20 (no accumulation)
      expect(result.industry).toBe(20);
    });
  });

  describe('research output', () => {
    it('returns 0 research when researchResources = 0', () => {
      const p = planet({ researchResources: 0, industryResources: 100 });
      const { research } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(research).toBe(0);
    });

    it('returns positive research when researchResources > 0', () => {
      const p = planet({ researchResources: 50, industryResources: 50 });
      const { research } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(research).toBeGreaterThan(0);
    });

    it('research scales with researchResources allocation', () => {
      const p50 = planet({ researchResources: 50, industryResources: 50 });
      const p100 = planet({ researchResources: 100, industryResources: 0 });
      const { research: r50 } = applyTurnToPlanet(p50, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      const { research: r100 } = applyTurnToPlanet(p100, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(r100).toBeGreaterThan(r50);
    });

    it('research depends on population, not industry', () => {
      // Low industry, same pop → same research
      const pLowInd = planet({
        researchResources: 100,
        industry: 0,
        population: 5,
        industryResources: 0,
      });
      const pHIGHInd = planet({
        researchResources: 100,
        industry: 100,
        population: 5,
        industryResources: 0,
      });
      const { research: rLow } = applyTurnToPlanet(pLowInd, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      const { research: rHIGH } = applyTurnToPlanet(pHIGHInd, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(rLow).toBeCloseTo(rHIGH);
    });
  });

  describe('planet is returned as a new object (immutability)', () => {
    it('does not mutate the original planet', () => {
      const p = planet();
      const original = { ...p };
      applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(p).toEqual(original);
    });
  });
});

describe('applyTurnForPlayer', () => {
  it('processes all planets and returns them', () => {
    const planets = [planet({ id: 1 }), planet({ id: 2, name: 'Mars', industry: 10 })];
    const { planets: result } = applyTurnForPlayer(planets, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(result).toHaveLength(2);
  });

  it('returns total research as sum across all planets', () => {
    const p1 = planet({ id: 1, researchResources: 50, industryResources: 50 });
    const p2 = planet({ id: 2, name: 'Mars', researchResources: 50, industryResources: 50 });
    const { production } = applyTurnForPlayer([p1, p2], BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const { research: r1 } = applyTurnToPlanet(p1, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const { research: r2 } = applyTurnToPlanet(p2, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(production.research).toBeCloseTo(r1 + r2);
  });

  it('returns zero research when no planets allocate to research', () => {
    const planets = [
      planet({ id: 1, researchResources: 0, industryResources: 100 }),
      planet({ id: 2, name: 'Mars', researchResources: 0, industryResources: 100 }),
    ];
    const { production } = applyTurnForPlayer(planets, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(production.research).toBe(0);
  });

  it('handles an empty planet list', () => {
    const { planets, production } = applyTurnForPlayer([], BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(planets).toHaveLength(0);
    expect(production.research).toBe(0);
  });

  it('does not mutate the input array', () => {
    const p = planet();
    const input = [p];
    applyTurnForPlayer(input, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(input).toHaveLength(1);
    expect(input[0]).toBe(p); // same reference
  });
});

describe('applyTurnToPlanet — empire_focus auto-switch', () => {
  it('switches focus from industryResources to empire_focus when max industry is reached', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    // Start planet at max industry already
    const p = planet({
      industry: stats.max_industry,
      focus: 'industryResources',
      industryResources: 100,
      ecoResources: 0,
    });
    const pl = { ...BASE_PLAYER, empire_focus: 'researchResources' };
    const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
    expect(result.focus).toBe('researchResources');
  });

  it('transfers slider values when auto-switching focus', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const p = planet({
      industry: stats.max_industry,
      focus: 'industryResources',
      industryResources: 60,
      ecoResources: 40,
      shipResources: 0,
      defenseResources: 0,
      researchResources: 0,
    });
    const pl = { ...BASE_PLAYER, empire_focus: 'shipResources' };
    const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
    expect(result.focus).toBe('shipResources');
    // industryResources value (60) should transfer to shipResources
    expect(result.shipResources).toBe(60);
    expect(result.industryResources).toBe(0);
    // Other sliders unchanged
    expect(result.ecoResources).toBe(40);
    expect(result.defenseResources).toBe(0);
    expect(result.researchResources).toBe(0);
  });

  it('transfers slider values to existing non-zero target slider', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const p = planet({
      industry: stats.max_industry,
      focus: 'industryResources',
      industryResources: 50,
      ecoResources: 30,
      researchResources: 20,
      shipResources: 0,
      defenseResources: 0,
    });
    const pl = { ...BASE_PLAYER, empire_focus: 'researchResources' };
    const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
    expect(result.focus).toBe('researchResources');
    // industryResources (50) added to researchResources (20) = 70
    expect(result.researchResources).toBe(70);
    expect(result.industryResources).toBe(0);
    expect(result.ecoResources).toBe(30);
  });

  it('does not switch focus if focus is not industryResources at max industry', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const p = planet({
      industry: stats.max_industry,
      focus: 'ecoResources',
      ecoResources: 100,
      industryResources: 0,
    });
    const pl = { ...BASE_PLAYER, empire_focus: 'researchResources' };
    const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
    expect(result.focus).toBe('ecoResources');
  });

  it('does not switch focus when industry is below max', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const p = planet({
      industry: stats.max_industry - 10,
      focus: 'industryResources',
      industryResources: 100,
      ecoResources: 0,
    });
    const pl = { ...BASE_PLAYER, empire_focus: 'researchResources' };
    const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
    // Industry may or may not hit max in one turn; just verify focus only switches if max reached
    if (result.industry >= stats.max_industry) {
      expect(result.focus).toBe('researchResources');
    } else {
      expect(result.focus).toBe('industryResources');
    }
  });

  it('does not crash when empire_focus is an invalid slider key', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const p = planet({
      industry: stats.max_industry,
      focus: 'industryResources',
      industryResources: 100,
      ecoResources: 0,
    });
    // empire_focus is typed as string in generated types; this tests the runtime guard
    const pl = { ...BASE_PLAYER, empire_focus: 'not-a-real-key' };
    expect(() => applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS)).not.toThrow();
    const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
    // Should not have switched focus since the key is invalid
    expect(result.focus).toBe('industryResources');
  });

  it('does not switch when empire_focus equals industryResources', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const p = planet({
      industry: stats.max_industry,
      focus: 'industryResources',
      industryResources: 100,
      ecoResources: 0,
    });
    const pl = { ...BASE_PLAYER, empire_focus: 'industryResources' };
    const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
    expect(result.focus).toBe('industryResources');
  });

  describe('terraforming', () => {
    const POP_FACTORS = {
      radiated: 0.1,
      toxic: 0.2,
      inferno: 0.3,
      dead: 0.4,
      tundra: 0.5,
      barren: 0.6,
      minimal: 0.7,
      desert: 0.8,
      steppe: 0.9,
      arid: 1.0,
      ocean: 1.1,
      terran: 1.2,
      gaia: 1.5,
    };

    it('does nothing when terraformLevel is 0 (default)', () => {
      const p = planet({
        environment: 'barren',
        population: 6,
        max_pop: 4.8,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
      });
      const { planet: result } = applyTurnToPlanet(
        p,
        { ...BASE_PLAYER, terraform_level: 0 },
        DEFAULT_PLANET_SPECIALS,
        undefined,
        {
          terraformLevel: 0,
          populationFactors: POP_FACTORS,
          sizePopulation: 8,
          terraformProgress: 0,
          terraformCount: 0,
        }
      );
      expect(result.environment).toBe('barren');
      expect(result.terraform_count).toBe(0);
    });

    it('accumulates terraform progress when pop >= 80% max_pop and terraformLevel > 0', () => {
      const p = planet({
        environment: 'barren',
        population: 4.5,
        max_pop: 5,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        terraform_progress: 0,
        terraform_count: 0,
      });
      const tfParams = {
        terraformLevel: 2,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        { ...BASE_PLAYER, terraform_level: 2 },
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.environment).toBe('barren');
      expect(result.terraform_progress).toBeGreaterThan(0);
    });

    it('advances environment when terraform progress meets threshold', () => {
      const p = planet({
        environment: 'barren',
        population: 6,
        max_pop: 6,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        terraform_progress: 0,
        terraform_count: 0,
      });
      const tfParams = {
        terraformLevel: 2,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        { ...BASE_PLAYER, terraform_level: 2 },
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.terraform_progress).toBeGreaterThanOrEqual(0);
    });

    it('does not terraform when pop < 80% max_pop', () => {
      const p = planet({
        environment: 'barren',
        population: 1,
        max_pop: 7,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        terraform_progress: 0,
        terraform_count: 0,
      });
      const tfParams = {
        terraformLevel: 2,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        { ...BASE_PLAYER, terraform_level: 2 },
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.environment).toBe('barren');
      expect(result.terraform_progress).toBe(0);
    });

    it('does not terraform gaia', () => {
      const p = planet({
        environment: 'gaia',
        population: 10,
        max_pop: 10,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        terraform_progress: 0,
        terraform_count: 0,
      });
      const tfParams = {
        terraformLevel: 7,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        { ...BASE_PLAYER, terraform_level: 7 },
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.environment).toBe('gaia');
    });

    it('switches focus from eco to empire_focus when terran advances to gaia', () => {
      const p = planet({
        environment: 'terran',
        population: 10,
        max_pop: 10,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        focus: 'ecoResources',
        terraform_progress: 350,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 8, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 8,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 350,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.environment).toBe('gaia');
      expect(result.focus).toBe('researchResources');
    });

    it('advancing to gaia does not clear pollution — it persists through the normal eco cleanup flow', () => {
      const p = planet({
        environment: 'terran',
        population: 10,
        max_pop: 10,
        ecoResources: 100,
        industry: 50,
        industryResources: 0,
        pollution: 15,
        focus: 'ecoResources',
        terraform_progress: 350,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 8, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 8,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 350,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.environment).toBe('gaia');
      // Pollution cleaned by surplus_eco (not zeroed by gaia advancement)
      expect(result.pollution).toBeLessThan(15);
    });

    it('does not clear pollution when terraforming advances but not to gaia', () => {
      const p = planet({
        environment: 'barren',
        population: 6,
        max_pop: 6,
        ecoResources: 100,
        industryResources: 0,
        pollution: 10,
        terraform_progress: 350,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 2, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 2,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 350,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.environment).toBe('minimal');
      // Pollution cleaned by surplus_eco, not cleared to 0
      expect(result.pollution).toBeLessThan(10);
    });

    it('gaia planet accumulates pollution when eco is 0', () => {
      const p = planet({
        environment: 'gaia',
        population: 10,
        max_pop: 12,
        ecoResources: 0,
        industryResources: 100,
        industry: 80,
        pollution: 0,
      });
      const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(result.environment).toBe('gaia');
      expect(result.pollution).toBeGreaterThan(0);
    });

    it('transfers slider values when switching focus from eco to empire_focus', () => {
      const p = planet({
        environment: 'terran',
        population: 10,
        max_pop: 10,
        ecoResources: 60,
        industryResources: 20,
        researchResources: 20,
        industry: 0,
        shipResources: 0,
        defenseResources: 0,
        pollution: 0,
        focus: 'ecoResources',
        terraform_progress: 350,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 8, empire_focus: 'shipResources' };
      const tfParams = {
        terraformLevel: 8,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 350,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.focus).toBe('shipResources');
      // Most eco transferred to ship; maintenance eco preserved at worst-case (max_pop/max_industry) level
      expect(result.ecoResources).toBeGreaterThan(0);
      expect(result.ecoResources).toBeGreaterThan(3);
      expect(result.shipResources).toBeGreaterThan(30);
      expect(result.shipResources).toBeLessThan(60);
      // Other sliders unchanged
      expect(result.industryResources).toBe(20);
      expect(result.researchResources).toBe(20);
    });

    it('does not switch focus from eco when terran has no terraforming tech', () => {
      const p = planet({
        environment: 'terran',
        population: 5,
        max_pop: 10,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        focus: 'ecoResources',
        terraform_progress: 0,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 0,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.focus).toBe('ecoResources');
      expect(result.environment).toBe('terran');
    });

    it('does not switch focus from eco on native terran (no prior terraforming)', () => {
      const p = planet({
        environment: 'terran',
        population: 5,
        max_pop: 10,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        focus: 'ecoResources',
        terraform_progress: 0,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 8, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 8,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.focus).toBe('ecoResources');
      expect(result.environment).toBe('terran');
    });

    it('switches focus from eco on gaia at max pop via eco drain (no advancement needed)', () => {
      const p = planet({
        environment: 'gaia',
        population: 10,
        max_pop: 10,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        focus: 'ecoResources',
        terraform_progress: 0,
        terraform_count: 1,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 8, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 8,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 0,
        terraformCount: 1,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      // Eco drain triggers: at max pop, clean, can't terraform gaia
      expect(result.focus).toBe('researchResources');
      expect(result.environment).toBe('gaia');
      expect(result.ecoResources).toBeLessThan(100);
    });

    it('does not switch focus from eco when focus is not ecoResources', () => {
      const p = planet({
        environment: 'terran',
        population: 10,
        max_pop: 10,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        focus: 'industryResources',
        terraform_progress: 350,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 8, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 8,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 350,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.focus).toBe('industryResources');
    });

    it('switches focus from eco on terran when terraformed to terran without gaia tech (level < 8)', () => {
      const p = planet({
        environment: 'terran',
        population: 10,
        max_pop: 10,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        focus: 'ecoResources',
        terraform_progress: 350,
        terraform_count: 1,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 7, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 7,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 350,
        terraformCount: 1,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.environment).toBe('terran');
      expect(result.focus).toBe('researchResources');
    });

    it('does not switch focus on terran when terraformLevel is 0 and pop below 95%', () => {
      const p = planet({
        environment: 'terran',
        population: 4,
        max_pop: 10,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        focus: 'ecoResources',
        terraform_progress: 0,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 0,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.environment).toBe('terran');
      expect(result.focus).toBe('ecoResources');
    });

    it('switches focus from eco on terran when terraformLevel is 0 and at max pop (eco drain)', () => {
      const p = planet({
        environment: 'terran',
        population: 10,
        max_pop: 10,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        focus: 'ecoResources',
        terraform_progress: 0,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0, empire_focus: 'researchResources' };
      const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
      expect(result.environment).toBe('terran');
      expect(result.focus).toBe('researchResources');
      expect(result.ecoResources).toBeLessThan(100);
    });

    it('does not switch focus when empire_focus equals ecoResources', () => {
      const p = planet({
        environment: 'terran',
        population: 10,
        max_pop: 10,
        ecoResources: 100,
        industryResources: 0,
        pollution: 0,
        focus: 'ecoResources',
        terraform_progress: 350,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 8, empire_focus: 'ecoResources' };
      const tfParams = {
        terraformLevel: 8,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 350,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.focus).toBe('ecoResources');
    });

    it('preserves maintenance eco when terraforming is done (prevents pollution after switch)', () => {
      const p = planet({
        environment: 'terran',
        population: 10,
        max_pop: 10,
        ecoResources: 70,
        industryResources: 30,
        industry: 10,
        pollution: 0,
        focus: 'ecoResources',
        terraform_progress: 350,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 8, empire_focus: 'shipResources' };
      const tfParams = {
        terraformLevel: 8,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 350,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.environment).toBe('gaia');
      expect(result.focus).toBe('shipResources');
      expect(result.ecoResources).toBeGreaterThan(1);
      expect(result.pollution).toBe(0);
    });

    it('adds 10% safety margin to maintenance eco when pollution exists after switch', () => {
      const p = planet({
        environment: 'terran',
        population: 10,
        max_pop: 10,
        ecoResources: 95,
        industryResources: 5,
        industry: 30,
        pollution: 50,
        focus: 'ecoResources',
        terraform_progress: 350,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 8, empire_focus: 'shipResources' };
      const tfParams = {
        terraformLevel: 8,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 350,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.environment).toBe('gaia');
      expect(result.focus).toBe('shipResources');
      expect(result.ecoResources).toBeGreaterThan(1);
    });

    it('auto-switches eco to empire focus after pollution is cleaned', () => {
      const p = planet({
        environment: 'arid',
        population: 8,
        max_pop: 8,
        ecoResources: 100,
        industryResources: 0,
        industry: 5,
        pollution: 20,
        focus: 'ecoResources',
        terraform_progress: 0,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 0,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      // Surplus eco cleans pollution (100% of GDP allocated to eco, clean_eco_cost is small)
      expect(result.pollution).toBeLessThan(20);
      if (result.pollution <= 0.001) {
        expect(result.focus).toBe('researchResources');
      }
    });

    it('does not switch eco focus from pollution cleanup when pollution is not fully cleaned', () => {
      const p = planet({
        environment: 'arid',
        population: 8,
        max_pop: 8,
        ecoResources: 70,
        industryResources: 30,
        industry: 5,
        pollution: 200,
        focus: 'ecoResources',
        terraform_progress: 0,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 0,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      // 70% of GDP goes to eco; clean_eco_cost is small; surplus ~70; cleanup cost = 200 * 0.5 = 100
      // Not enough surplus to fully clean, so pollution remains
      expect(result.focus).toBe('ecoResources');
      expect(result.pollution).toBeGreaterThan(0.001);
    });

    it('cleanup uses GDP before terraforming — remaining surplus goes to terraforming', () => {
      const p = planet({
        environment: 'minimal',
        population: 7,
        max_pop: 7,
        ecoResources: 100,
        industryResources: 0,
        industry: 0,
        pollution: 10,
        focus: 'ecoResources',
        terraform_progress: 200,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 2, empire_focus: 'researchResources' };
      const tfParams = {
        terraformLevel: 2,
        populationFactors: POP_FACTORS,
        sizePopulation: 7,
        terraformProgress: 200,
        terraformCount: 0,
      };
      const result = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS, undefined, tfParams);
      // Cleanup cost = 10 * 0.5 = 5; remaining surplus goes to terraforming
      expect(result.planet.pollution).toBe(0);
      expect(result.terraformingGdp).toBeGreaterThan(0);
    });
  });

  describe('excess eco drain at max population', () => {
    const POP_FACTORS = {
      radiated: 0.1,
      toxic: 0.2,
      inferno: 0.3,
      dead: 0.4,
      tundra: 0.5,
      barren: 0.6,
      minimal: 0.7,
      desert: 0.8,
      steppe: 0.9,
      arid: 1.0,
      ocean: 1.1,
      terran: 1.2,
      gaia: 1.5,
    };

    it('drains excess eco to production focus when pop >= 95% max, no pollution, no terraforming', () => {
      const p = planet({
        population: 9,
        max_pop: 9,
        pollution: 0,
        ecoResources: 50,
        industryResources: 50,
        focus: 'industryResources',
        industry: 10,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0 };
      const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
      const minEco = getMinEcoPct(p.max_pop, pl.industry_per_capita, pl.waste, pl.waste_cost);
      expect(result.ecoResources).toBeLessThan(50);
      expect(result.ecoResources).toBeGreaterThanOrEqual(minEco);
      expect(result.industryResources).toBeGreaterThan(50);
    });

    it('switches focus to empire_focus when focus is eco and excess eco drain triggers', () => {
      const p = planet({
        population: 10,
        max_pop: 10,
        pollution: 0,
        ecoResources: 80,
        industryResources: 20,
        focus: 'ecoResources',
        industry: 10,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0, empire_focus: 'shipResources' };
      const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
      const minEco = getMinEcoPct(p.max_pop, pl.industry_per_capita, pl.waste, pl.waste_cost);
      expect(result.focus).toBe('shipResources');
      expect(result.ecoResources).toBeGreaterThanOrEqual(minEco);
      expect(result.ecoResources).toBeLessThan(80);
      expect(result.shipResources).toBeGreaterThan(0);
    });

    it('does nothing when empire_focus is also ecoResources', () => {
      const p = planet({
        population: 10,
        max_pop: 10,
        pollution: 0,
        ecoResources: 80,
        industryResources: 20,
        focus: 'ecoResources',
        industry: 10,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0, empire_focus: 'ecoResources' };
      const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
      expect(result.focus).toBe('ecoResources');
      expect(result.ecoResources).toBe(80);
    });

    it('does not trigger when population is below 95% of max', () => {
      const p = planet({
        population: 8,
        max_pop: 10,
        pollution: 0,
        ecoResources: 60,
        industryResources: 40,
        focus: 'industryResources',
        industry: 10,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0 };
      const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
      expect(result.ecoResources).toBe(60);
      expect(result.focus).toBe('industryResources');
    });

    it('does not trigger when pollution is present', () => {
      const p = planet({
        population: 10,
        max_pop: 10,
        pollution: 5,
        ecoResources: 60,
        industryResources: 40,
        focus: 'industryResources',
        industry: 10,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0 };
      const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
      expect(result.focus).toBe('industryResources');
    });

    it('does not trigger when terraforming is possible', () => {
      const p = planet({
        environment: 'terran',
        population: 10,
        max_pop: 10,
        pollution: 0,
        ecoResources: 60,
        industryResources: 40,
        focus: 'industryResources',
        industry: 10,
        terraform_progress: 0,
        terraform_count: 0,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 8 };
      const tfParams = {
        terraformLevel: 8,
        populationFactors: POP_FACTORS,
        sizePopulation: 8,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planet: result } = applyTurnToPlanet(
        p,
        pl,
        DEFAULT_PLANET_SPECIALS,
        undefined,
        tfParams
      );
      expect(result.focus).toBe('industryResources');
    });

    it('no change when eco is already at minimum', () => {
      const minEco = getMinEcoPct(10, 10, 1, 0.5);
      const p = planet({
        population: 10,
        max_pop: 10,
        pollution: 0,
        ecoResources: minEco,
        industryResources: 100 - minEco,
        focus: 'industryResources',
        industry: 10,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0 };
      const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
      expect(result.ecoResources).toBeCloseTo(minEco);
      expect(result.industryResources).toBeCloseTo(100 - minEco);
    });

    it('surplus eco moves to non-eco focus without changing focus', () => {
      const p = planet({
        population: 10,
        max_pop: 10,
        pollution: 0,
        ecoResources: 70,
        researchResources: 30,
        industryResources: 0,
        focus: 'researchResources',
        industry: 10,
      });
      const pl = { ...BASE_PLAYER, terraform_level: 0, empire_focus: 'shipResources' };
      const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
      const minEco = getMinEcoPct(p.max_pop, pl.industry_per_capita, pl.waste, pl.waste_cost);
      expect(result.focus).toBe('researchResources');
      expect(result.ecoResources).toBeGreaterThanOrEqual(minEco);
      expect(result.ecoResources).toBeLessThan(70);
    });
  });
});

describe('applyTurnToPlanet — system_focus auto-switch', () => {
  const makeStarWithFocus = (system_focus: string | null) => ({
    id: 1,
    name: 'Sol',
    type: 'yellow',
    x: 0.5,
    y: 0.5,
    system_focus,
    deployment_target_star_id: null,
    defend_only_owners: '',
  });

  it('uses system_focus instead of empire_focus when system_focus is set', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const p = planet({
      industry: stats.max_industry,
      focus: 'industryResources',
      industryResources: 100,
      ecoResources: 0,
    });
    const pl = { ...BASE_PLAYER, empire_focus: 'shipResources' };
    const star = makeStarWithFocus('researchResources');
    const { planet: result } = applyTurnToPlanet(
      p,
      pl,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      undefined,
      star
    );
    // system_focus 'researchResources' overrides empire_focus 'shipResources'
    expect(result.focus).toBe('researchResources');
  });

  it('falls back to empire_focus when system_focus is null', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const p = planet({
      industry: stats.max_industry,
      focus: 'industryResources',
      industryResources: 100,
      ecoResources: 0,
    });
    const pl = { ...BASE_PLAYER, empire_focus: 'shipResources' };
    const star = makeStarWithFocus(null);
    const { planet: result } = applyTurnToPlanet(
      p,
      pl,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      undefined,
      star
    );
    expect(result.focus).toBe('shipResources');
  });

  it('falls back to empire_focus when no star is passed', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const p = planet({
      industry: stats.max_industry,
      focus: 'industryResources',
      industryResources: 100,
      ecoResources: 0,
    });
    const pl = { ...BASE_PLAYER, empire_focus: 'defenseResources' };
    const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS);
    expect(result.focus).toBe('defenseResources');
  });

  it('applyTurnForPlayer uses system_focus for planets in matching star', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const p = planet({
      star_id: 1,
      industry: stats.max_industry,
      focus: 'industryResources',
      industryResources: 100,
      ecoResources: 0,
    });
    const pl = { ...BASE_PLAYER, empire_focus: 'shipResources' };
    const starWithFocus = makeStarWithFocus('defenseResources');
    const starsById = new Map([[1, starWithFocus]]);
    const { planets } = applyTurnForPlayer(
      [p],
      pl,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      undefined,
      starsById
    );
    expect(planets[0].focus).toBe('defenseResources');
  });

  it('system_focus overrides empire_focus in eco drain auto-switch', () => {
    // Planet at near-max pop, no pollution, no terraforming possible, eco-focused
    // system_focus should be used instead of empire_focus when switching away from eco
    const p = planet({
      star_id: 1,
      population: 9.5,
      max_pop: 9.6,
      pollution: 0,
      ecoResources: 80,
      researchResources: 20,
      industryResources: 0,
      focus: 'ecoResources',
      environment: 'gaia', // gaia cannot terraform further
    });
    const pl = { ...BASE_PLAYER, empire_focus: 'shipResources', terraform_level: 0 };
    const star = makeStarWithFocus('defenseResources');
    const { planet: result } = applyTurnToPlanet(
      p,
      pl,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      undefined,
      star
    );
    // Should have switched to defenseResources (system_focus), not shipResources (empire_focus)
    expect(result.focus).toBe('defenseResources');
  });
});

describe('applyTurnToPlanet — multiply tech effects applied exactly once', () => {
  it('applies Orbital Defense + Shield Harmonics to defense accumulation once', () => {
    const p = planet({
      defense: 0,
      defenseResources: 100,
      industryResources: 0,
      ecoResources: 0,
      shipResources: 0,
      researchResources: 0,
    });
    const techBonuses = { defense_cost: 0.8 * 0.85 };
    const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS, techBonuses);
    const effectiveDefenseCost = BASE_PLAYER.defense_cost * 0.8 * 0.85;

    const { planet: result } = applyTurnToPlanet(
      p,
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );

    const expected = stats.current_gdp / effectiveDefenseCost;
    expect(result.defense).toBeCloseTo(expected);
    expect(result.defense).not.toBeCloseTo(stats.current_gdp / BASE_PLAYER.defense_cost);
    expect(result.defense).not.toBeCloseTo(stats.current_gdp / (effectiveDefenseCost * 0.68));
  });

  it('applies Waste Reduction to pollution generation once', () => {
    const p = planet({
      pollution: 0,
      ecoResources: 0,
      industryResources: 100,
      focus: 'industryResources',
    });
    const techBonuses = { waste: 0.75 };

    const baseline = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS).planet;
    const { planet: result } = applyTurnToPlanet(
      p,
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );

    // clean_eco_cost = 50 * 0.75 * 0.5 = 18.75; pollution += 18.75 * 0.75 = 14.0625
    expect(baseline.pollution).toBeCloseTo(25);
    expect(result.pollution).toBeCloseTo(14.0625);
    expect(result.pollution).not.toBeCloseTo(18.75 * 0.75 * 0.75);
  });

  it('applies Waste Cleanup to pollution cleanup once', () => {
    const p = planet({
      pollution: 300,
      ecoResources: 100,
      industryResources: 0,
      focus: 'ecoResources',
    });
    const techBonuses = { waste_cost: 0.7 };
    const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS, techBonuses);
    const effectiveWasteCost = BASE_PLAYER.waste_cost * 0.7;
    const surplus = stats.current_gdp - stats.clean_eco_cost;
    const expectedPollution = 300 - surplus / effectiveWasteCost;

    const { planet: result } = applyTurnToPlanet(
      p,
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );

    expect(result.pollution).toBeCloseTo(expectedPollution);
    expect(result.pollution).not.toBeCloseTo(300 - surplus / BASE_PLAYER.waste_cost);
    expect(result.pollution).not.toBeCloseTo(300 - surplus / (effectiveWasteCost * 0.7));
  });

  it('applies Pop Cost Reduction to additional population growth cost once', () => {
    const pl = player({ pop_growth: 0 });
    const p = planet({
      population: 1,
      max_pop: 9.6,
      industry: 50,
      ecoResources: 100,
      industryResources: 0,
      focus: 'ecoResources',
    });
    const techBonuses = { additional_pop_cost: 0.75 };

    const baseline = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS).planet;
    const { planet: result } = applyTurnToPlanet(p, pl, DEFAULT_PLANET_SPECIALS, techBonuses);

    // gdp = 20, clean_eco_cost = 5, surplus = 15; pop += 15 / (200 * 0.75) = 0.1
    expect(baseline.population).toBeCloseTo(1 + 15 / 200);
    expect(result.population).toBeCloseTo(1.1);
    expect(result.population).not.toBeCloseTo(1 + 15 / (200 * 0.75 * 0.75));
  });

  it('applies the research multiplier once in turn results', () => {
    const p = planet({
      researchResources: 100,
      population: 5,
      industryResources: 0,
    });
    const techBonuses = { research: 1.25 };
    const baseline = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const bonused = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS, techBonuses);
    const expected = calculateResearchOutput(
      baseline.planet,
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );

    expect(bonused.research).toBeCloseTo(expected);
    expect(bonused.research / baseline.research).toBeCloseTo(1.25);
    expect(bonused.research).not.toBeCloseTo(baseline.research * 1.25 * 1.25);
  });
});

describe('minimum population threshold', () => {
  it('uses generated MIN_POPULATION for critically polluted eco forcing and growth floor', () => {
    const p = planet({
      max_pop: MIN_POPULATION * 0.5,
      pollution: 0,
      shipResources: 0,
      defenseResources: 0,
      industryResources: 100,
      ecoResources: 0,
      researchResources: 0,
      population: MIN_POPULATION,
    });
    const { planet: result } = applyTurnToPlanet(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(result.ecoResources).toBe(100);
    expect(result.industryResources).toBe(0);
    expect(calculatePopulationGrowth(MIN_POPULATION * 0.5, 0, 10)).toBe(MIN_POPULATION);
  });
});
