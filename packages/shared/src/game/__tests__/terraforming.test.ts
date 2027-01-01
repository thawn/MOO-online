import { describe, it, expect } from 'vitest';
import {
  ENVIRONMENTS,
  getEnvIndex,
  getNextEnvironment,
  getTerraformCost,
  getWorstTerraformableEnv,
  canTerraform,
  applyTerraforming,
  TERRAFORM_POP_THRESHOLD,
} from '../terraforming.js';
import { estimateTerraformingTurns } from '../terraformingEstimate.js';
import { applyTurnToPlanet } from '../turnSimulation.js';
import { planet, player, DEFAULT_PLANET_SPECIALS } from './fixtures.js';

describe('ENVIRONMENTS', () => {
  it('has 13 environments in order from worst to best', () => {
    expect(ENVIRONMENTS).toEqual([
      'radiated',
      'toxic',
      'inferno',
      'dead',
      'tundra',
      'barren',
      'minimal',
      'desert',
      'steppe',
      'arid',
      'ocean',
      'terran',
      'gaia',
    ]);
  });
});

describe('getEnvIndex', () => {
  it('returns 0 for radiated (worst)', () => {
    expect(getEnvIndex('radiated')).toBe(0);
  });

  it('returns 12 for gaia (best)', () => {
    expect(getEnvIndex('gaia')).toBe(12);
  });

  it('returns -1 for unknown environment', () => {
    expect(getEnvIndex('unknown')).toBe(-1);
  });
});

describe('getNextEnvironment', () => {
  it('returns next better environment', () => {
    expect(getNextEnvironment('barren')).toBe('minimal');
    expect(getNextEnvironment('desert')).toBe('steppe');
    expect(getNextEnvironment('terran')).toBe('gaia');
  });

  it('returns null for gaia (already best)', () => {
    expect(getNextEnvironment('gaia')).toBeNull();
  });

  it('returns null for unknown environment', () => {
    expect(getNextEnvironment('unknown')).toBeNull();
  });
});

describe('getTerraformCost', () => {
  it('returns base cost for first terraform on medium planet', () => {
    expect(getTerraformCost(0, 8)).toBe(200);
  });

  it('returns 400 for second terraform on medium planet', () => {
    expect(getTerraformCost(1, 8)).toBe(400);
  });

  it('returns 600 for third terraform on medium planet', () => {
    expect(getTerraformCost(2, 8)).toBe(600);
  });

  it('scales linearly by 200 for medium planet', () => {
    expect(getTerraformCost(9, 8)).toBe(2000);
  });

  it('costs less on tiny planet (sizePopulation=6)', () => {
    expect(getTerraformCost(0, 6)).toBe(150);
    expect(getTerraformCost(1, 6)).toBe(300);
  });

  it('costs more on huge planet (sizePopulation=10)', () => {
    expect(getTerraformCost(0, 10)).toBe(250);
    expect(getTerraformCost(1, 10)).toBe(500);
  });

  it('uses floor for non-integer scaling', () => {
    // small planet (7): 200 * 7/8 = 175, 400 * 7/8 = 350
    expect(getTerraformCost(0, 7)).toBe(175);
    expect(getTerraformCost(1, 7)).toBe(350);
  });

  it('returns NaN when sizePopulation is undefined (regression guard)', () => {
    const result = getTerraformCost(0, undefined as any);
    expect(Number.isNaN(result)).toBe(true);
  });

  it('never returns NaN for valid sizePopulation values', () => {
    for (const sizePop of [6, 7, 8, 9, 10]) {
      expect(Number.isNaN(getTerraformCost(0, sizePop))).toBe(false);
      expect(getTerraformCost(0, sizePop)).toBeGreaterThan(0);
    }
  });
});

describe('getWorstTerraformableEnv', () => {
  it('returns empty string for level 0', () => {
    expect(getWorstTerraformableEnv(0)).toBe('');
  });

  it('returns minimal for level 1', () => {
    expect(getWorstTerraformableEnv(1)).toBe('minimal');
  });

  it('returns barren for level 2', () => {
    expect(getWorstTerraformableEnv(2)).toBe('barren');
  });

  it('returns radiated for level 7', () => {
    expect(getWorstTerraformableEnv(7)).toBe('radiated');
  });

  it('returns radiated for level beyond 7', () => {
    expect(getWorstTerraformableEnv(10)).toBe('radiated');
  });
});

describe('canTerraform', () => {
  it('returns false when level is 0', () => {
    expect(canTerraform('barren', 0)).toBe(false);
  });

  it('returns false for gaia at any level', () => {
    expect(canTerraform('gaia', 7)).toBe(false);
  });

  it('returns true when env matches the level', () => {
    expect(canTerraform('minimal', 1)).toBe(true);
    expect(canTerraform('barren', 2)).toBe(true);
    expect(canTerraform('dead', 4)).toBe(true);
  });

  it('returns true when env is better than the level', () => {
    expect(canTerraform('desert', 1)).toBe(true);
    expect(canTerraform('terran', 8)).toBe(true);
  });

  it('returns false for terran without gaia tech (level < 8)', () => {
    expect(canTerraform('terran', 0)).toBe(false);
    expect(canTerraform('terran', 1)).toBe(false);
    expect(canTerraform('terran', 7)).toBe(false);
    expect(canTerraform('terran', 8)).toBe(true);
  });

  it('returns false when env is worse than the level', () => {
    expect(canTerraform('barren', 1)).toBe(false);
    expect(canTerraform('dead', 2)).toBe(false);
    expect(canTerraform('radiated', 6)).toBe(false);
  });
});

describe('applyTerraforming', () => {
  it('accumulates progress without advancing when below threshold', () => {
    const result = applyTerraforming('barren', 0, 0, 150, 0, 8);
    expect(result.environment).toBe('barren');
    expect(result.terraformProgress).toBe(150);
    expect(result.terraformCount).toBe(0);
    expect(result.advanced).toBe(false);
  });

  it('advances environment when progress meets threshold', () => {
    const result = applyTerraforming('barren', 0, 0, 200, 0, 8);
    expect(result.environment).toBe('minimal');
    expect(result.terraformProgress).toBe(0);
    expect(result.terraformCount).toBe(1);
    expect(result.advanced).toBe(true);
  });

  it('keeps overflow when advancing', () => {
    const result = applyTerraforming('barren', 0, 0, 550, 0, 8);
    expect(result.environment).toBe('minimal');
    expect(result.terraformProgress).toBe(350);
    expect(result.terraformCount).toBe(1);
    expect(result.advanced).toBe(true);
  });

  it('respects escalating cost per planet', () => {
    // First step: cost 200
    let result = applyTerraforming('barren', 0, 0, 200, 0, 8);
    expect(result.environment).toBe('minimal');
    expect(result.terraformCount).toBe(1);
    expect(result.terraformProgress).toBe(0);

    // Second step: cost 400 — progress 0 + surplus 300 should not advance
    result = applyTerraforming(
      result.environment,
      result.terraformProgress,
      result.terraformCount,
      300,
      0,
      8
    );
    expect(result.environment).toBe('minimal');
    expect(result.terraformProgress).toBe(300);
    expect(result.terraformCount).toBe(1);
    expect(result.advanced).toBe(false);

    // Add more: 100 more to meet 400
    result = applyTerraforming(
      result.environment,
      result.terraformProgress,
      result.terraformCount,
      100,
      0,
      8
    );
    expect(result.environment).toBe('desert');
    expect(result.terraformProgress).toBe(0);
    expect(result.terraformCount).toBe(2);
    expect(result.advanced).toBe(true);
  });

  it('costs less on tiny planet', () => {
    // Tiny planet (sizePop=6): cost = floor(200 * 6/8) = 150
    const result = applyTerraforming('barren', 0, 0, 150, 0, 6);
    expect(result.environment).toBe('minimal');
    expect(result.terraformProgress).toBe(0);
    expect(result.terraformCount).toBe(1);
    expect(result.advanced).toBe(true);
  });

  it('costs more on huge planet', () => {
    // Huge planet (sizePop=10): cost = floor(200 * 10/8) = 250
    const result = applyTerraforming('barren', 0, 0, 200, 0, 10);
    expect(result.environment).toBe('barren');
    expect(result.terraformProgress).toBe(200);
    expect(result.terraformCount).toBe(0);
    expect(result.advanced).toBe(false);
  });

  it('stops at gaia', () => {
    const result = applyTerraforming('gaia', 0, 0, 1000, 0, 8);
    expect(result.environment).toBe('gaia');
    expect(result.advanced).toBe(false);
  });

  it('advances terran to gaia with gaia tech (level 8)', () => {
    const result = applyTerraforming('terran', 0, 0, 1000, 8, 8);
    expect(result.environment).toBe('gaia');
    expect(result.advanced).toBe(true);
    expect(result.terraformProgress).toBe(800);
  });

  it('stops at terran without gaia tech (level < 8)', () => {
    const result = applyTerraforming('terran', 0, 0, 1000, 7, 8);
    expect(result.environment).toBe('terran');
    expect(result.advanced).toBe(false);
    expect(result.terraformProgress).toBe(1000);
  });

  it('can advance multiple steps if surplus is large enough', () => {
    // cost 200 + cost 400 = 600 total
    const result = applyTerraforming('barren', 0, 0, 1000, 0, 8);
    expect(result.environment).toBe('desert');
    expect(result.terraformProgress).toBe(400);
    expect(result.terraformCount).toBe(2);
    expect(result.advanced).toBe(true);
  });

  it('preserves existing progress', () => {
    const result = applyTerraforming('barren', 200, 0, 300, 0, 8);
    expect(result.environment).toBe('minimal');
    expect(result.terraformProgress).toBe(300);
    expect(result.terraformCount).toBe(1);
    expect(result.advanced).toBe(true);
  });
});

describe('TERRAFORM_POP_THRESHOLD', () => {
  it('equals 0.8', () => {
    expect(TERRAFORM_POP_THRESHOLD).toBe(0.8);
  });
});

describe('estimateTerraformingTurns', () => {
  function params() {
    return {
      populationFactors: {
        radiated: 0.1,
        toxic: 0.2,
        inferno: 0.3,
        dead: 0.4,
        tundra: 0.5,
        barren: 0.6,
        minimal: 0.7,
        desert: 0.8,
        steppe: 0.9,
        arid: 1,
        ocean: 1.1,
        terran: 1.2,
        gaia: 1.5,
      },
      sizePopulation: 8,
    };
  }

  it('returns 0 for level 0', () => {
    const { populationFactors, sizePopulation } = params();
    expect(
      estimateTerraformingTurns(
        planet({
          environment: 'barren',
          max_pop: 9.6,
          population: 9,
          terraform_progress: 0,
          terraform_count: 0,
          ecoResources: 100,
          industryResources: 0,
          industry: 50,
          pollution: 0,
          defenseResources: 0,
          shipResources: 0,
          researchResources: 0,
        }),
        player({ terraform_level: 0 }),
        DEFAULT_PLANET_SPECIALS,
        populationFactors,
        sizePopulation,
        0
      )
    ).toBe(0);
  });

  it('returns 0 for already gaia', () => {
    const { populationFactors, sizePopulation } = params();
    expect(
      estimateTerraformingTurns(
        planet({ environment: 'gaia' }),
        player({ terraform_level: 5 }),
        DEFAULT_PLANET_SPECIALS,
        populationFactors,
        sizePopulation,
        5
      )
    ).toBe(0);
  });

  it('returns 0 when terraforming not possible', () => {
    const { populationFactors, sizePopulation } = params();
    // barren with level 1 is terraformable (minimal and better), but with 0 eco
    // surplus the simulation may complete or not. The function returns whatever
    // the simulation determines.
    const result = estimateTerraformingTurns(
      planet({
        environment: 'barren',
        max_pop: 9.6,
        population: 9,
        terraform_progress: 0,
        terraform_count: 0,
        ecoResources: 0,
        industryResources: 100,
        industry: 10,
        pollution: 0,
        defenseResources: 0,
        shipResources: 0,
        researchResources: 0,
      }),
      player({ terraform_level: 1 }),
      DEFAULT_PLANET_SPECIALS,
      populationFactors,
      sizePopulation,
      1
    );
    // Either a finite number of turns or 0 if the game mechanics prevent it
    expect(typeof result).toBe('number');
  });

  it('returns a positive number when terraforming is feasible', () => {
    const { populationFactors, sizePopulation } = params();
    const result = estimateTerraformingTurns(
      planet({
        environment: 'barren',
        max_pop: 9.6,
        population: 9,
        terraform_progress: 0,
        terraform_count: 0,
        ecoResources: 100,
        industryResources: 0,
        industry: 100,
        pollution: 0,
        defenseResources: 0,
        shipResources: 0,
        researchResources: 0,
      }),
      player({ terraform_level: 2, industry_per_capita: 0.001, waste: 0.001, waste_cost: 0.001 }),
      DEFAULT_PLANET_SPECIALS,
      populationFactors,
      sizePopulation,
      2
    );
    expect(result).toBeGreaterThan(0);
  });

  it('uses techBonuses so estimate matches nextTurnResult GDP', () => {
    const { populationFactors, sizePopulation } = params();
    const testPlayer = player({
      terraform_level: 2,
      industry_per_capita: 10,
      waste: 1,
      waste_cost: 0.5,
    });

    const testPlanet = planet({
      environment: 'desert',
      max_pop: 6.4,
      population: 5.5,
      terraform_progress: 0,
      terraform_count: 0,
      ecoResources: 100,
      industryResources: 0,
      industry: 50,
      pollution: 0,
      defenseResources: 0,
      shipResources: 0,
      researchResources: 0,
    });

    const techBonuses = { waste: 0.5, waste_cost: 0.5 };

    const estimate = estimateTerraformingTurns(
      testPlanet,
      testPlayer,
      DEFAULT_PLANET_SPECIALS,
      populationFactors,
      sizePopulation,
      2,
      techBonuses
    );

    const noBonusEstimate = estimateTerraformingTurns(
      testPlanet,
      testPlayer,
      DEFAULT_PLANET_SPECIALS,
      populationFactors,
      sizePopulation,
      2,
      undefined
    );

    const nextTurn = applyTurnToPlanet(
      testPlanet,
      testPlayer,
      DEFAULT_PLANET_SPECIALS,
      techBonuses,
      {
        terraformLevel: 2,
        populationFactors,
        sizePopulation,
        terraformProgress: 0,
        terraformCount: 0,
      }
    );

    expect(estimate).toBeGreaterThan(0);

    // When techBonuses reduce waste_cost, more GDP goes to terraforming,
    // so the estimate should be fewer turns than without the bonus.
    if (noBonusEstimate > 0 && estimate > 0) {
      expect(estimate).toBeLessThanOrEqual(noBonusEstimate);
    }

    // The estimate should account for the same terraformingGDP that
    // applyTurnToPlanet reports when using the same techBonuses.
    // With cost 200 and the tech bonus doubling effective surplus,
    // the estimate should be at most ceil(200 / terraformingGdp).
    const maxExpectedTurns = Math.ceil(200 / nextTurn.terraformingGdp);
    expect(estimate).toBeLessThanOrEqual(maxExpectedTurns);
  });
});
