import { describe, expect, it } from 'vitest';
import type { Star } from '../../types/star.js';
import {
  computeGovernorAllocation,
  resolveEffectivePlanetAllocation,
  resolveEffectiveGovernor,
  resolveEffectiveGovernorAssignment,
  type GovernorType,
} from '../governors.js';
import { DEFAULT_PLANET_SPECIALS, planet, player } from './fixtures.js';
import { calculatePlanetStats } from '../planetStats.js';
import { applyPlanetTurnCore, type TurnTerraformingParams } from '../planetTurnCore.js';
import { applyTurnToPlanet } from '../turnSimulation.js';
import type { Planet } from '../../types/planet.js';
import type { Player } from '../../types/player.js';

const enabledPlayer = player({ governors_enabled: 1, empire_governor: 'none' });
const star = (governor?: GovernorType | 'inherit' | 'none'): Pick<Star, 'governor'> => ({
  governor,
});

describe('resolveEffectiveGovernor', () => {
  it('returns null when governors are not enabled', () => {
    expect(
      resolveEffectiveGovernor(
        planet({ governor: 'ship' }),
        star('research'),
        player({ governors_enabled: 0, empire_governor: 'terraform' })
      )
    ).toBeNull();
  });

  it('uses planet, then system, then empire precedence', () => {
    const empire = player({ governors_enabled: 1, empire_governor: 'terraform' });
    expect(resolveEffectiveGovernor(planet({ governor: 'ship' }), star('research'), empire)).toBe(
      'ship'
    );
    expect(
      resolveEffectiveGovernor(planet({ governor: 'inherit' }), star('research'), empire)
    ).toBe('research');
    expect(resolveEffectiveGovernor(planet({ governor: 'inherit' }), star('inherit'), empire)).toBe(
      'terraform'
    );
  });

  it('allows explicit none to stop inheritance', () => {
    const empire = player({ governors_enabled: 1, empire_governor: 'terraform' });
    expect(resolveEffectiveGovernor(planet({ governor: 'none' }), star('ship'), empire)).toBeNull();
    expect(
      resolveEffectiveGovernor(planet({ governor: 'inherit' }), star('none'), empire)
    ).toBeNull();
  });
});

const RAMP_TF: TurnTerraformingParams = {
  terraformLevel: 0,
  populationFactors: {},
  sizePopulation: 8,
  terraformProgress: 0,
  terraformCount: 0,
};

function nextTurnGdp(
  base: Planet,
  govPlayer: Player,
  ecoPct: number,
  tf: TurnTerraformingParams
): number {
  const candidate: Planet = {
    ...base,
    shipResources: 0,
    defenseResources: 0,
    industryResources: 100 - ecoPct,
    ecoResources: ecoPct,
    researchResources: 0,
    focus: 'industryResources',
  };
  const { planet: projected } = applyPlanetTurnCore(
    candidate,
    govPlayer,
    DEFAULT_PLANET_SPECIALS,
    undefined,
    tf,
    { governed: true, effectiveFocus: 'industryResources', skipTroopCap: true }
  );
  return calculatePlanetStats(projected, govPlayer, DEFAULT_PLANET_SPECIALS).current_gdp;
}

describe('computeGovernorAllocation', () => {
  it('ship governor builds industry until capped, then ships', () => {
    const growing = computeGovernorAllocation(
      planet({ governor: 'ship', industry: 50 }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(growing?.focus).toBe('industryResources');
    expect(growing?.sliders.industryResources).toBeGreaterThan(0);
    expect(growing?.sliders.ecoResources).toBeGreaterThanOrEqual(0);
    expect(
      (growing?.sliders.industryResources ?? 0) + (growing?.sliders.ecoResources ?? 0)
    ).toBeCloseTo(100);

    const capped = computeGovernorAllocation(
      planet({ governor: 'ship', industry: 200 }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(capped?.focus).toBe('shipResources');
    expect(capped?.sliders.shipResources).toBeGreaterThan(0);
    expect(capped?.sliders.industryResources).toBe(0);
  });

  it('research governor uses ecology at or below 60% population, then research', () => {
    const growing = computeGovernorAllocation(
      planet({ governor: 'research', max_pop: 10, population: 6 }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(growing?.focus).toBe('ecoResources');
    expect(growing?.sliders.ecoResources).toBe(100);

    const researching = computeGovernorAllocation(
      planet({ governor: 'research', max_pop: 10, population: 6.1 }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(researching?.focus).toBe('researchResources');
    expect(researching?.sliders.researchResources).toBeGreaterThan(0);
    expect(researching?.sliders.ecoResources).toBeGreaterThan(0);
  });

  it('terraform governor builds industry, then ecology until no further terraforming is possible', () => {
    const terraformPlayer = player({
      governors_enabled: 1,
      empire_governor: 'terraform',
      terraform_level: 2,
    });
    const industryPhase = computeGovernorAllocation(
      planet({ governor: 'inherit', environment: 'barren', industry: 50 }),
      terraformPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(industryPhase?.sliders.industryResources).toBeGreaterThan(0);
    expect(industryPhase?.sliders.ecoResources).toBeGreaterThan(0);

    const ecoPhase = computeGovernorAllocation(
      planet({ governor: 'inherit', environment: 'barren', industry: 200 }),
      terraformPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(ecoPhase?.sliders.ecoResources).toBe(100);

    const finished = computeGovernorAllocation(
      planet({ governor: 'inherit', environment: 'gaia', industry: 50 }),
      terraformPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(finished?.focus).toBe('industryResources');
    expect(finished?.sliders.shipResources).toBe(0);
    expect(finished?.sliders.industryResources).toBeGreaterThan(0);
  });
});

describe('computeGovernorAllocation — multiply tech bonuses', () => {
  it('applies defense cost tech bonus to defense governor target allocation once', () => {
    const defensePlanet = planet({
      governor: 'defense',
      governor_defense_target: 1,
      max_pop: 100,
      population: 100,
      industry: 1000,
      defense: 0,
    });
    const techBonuses = { defense_cost: 0.8 * 0.85 };

    const baseline = computeGovernorAllocation(
      defensePlanet,
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      null,
      undefined
    )!;
    const withTech = computeGovernorAllocation(
      defensePlanet,
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      techBonuses,
      null,
      undefined
    )!;

    // gdp = 2000, eco min = 25%; baseline pct = 1*1000/2000*100 = 50; tech = 34
    expect(baseline.sliders.defenseResources).toBeCloseTo(50);
    expect(withTech.sliders.defenseResources).toBeCloseTo(34);
    expect(withTech.sliders.defenseResources).not.toBeCloseTo(50 * 0.68 * 0.68);
  });
});

describe('ramp-up GDP optimization', () => {
  it('ship governor balances ecology and industry to maximize next-turn GDP', () => {
    const base = planet({ governor: 'ship', industry: 50 });
    const allocation = computeGovernorAllocation(
      base,
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      null,
      RAMP_TF
    )!;
    const eco = allocation.sliders.ecoResources;
    const industry = allocation.sliders.industryResources;

    expect(eco).toBeGreaterThan(25);
    expect(eco).toBeLessThan(100);
    expect(industry).toBeGreaterThan(0);
    expect(eco + industry).toBeCloseTo(100);

    const chosenGdp = nextTurnGdp(base, enabledPlayer, eco, RAMP_TF);
    expect(chosenGdp).toBeGreaterThan(nextTurnGdp(base, enabledPlayer, 0, RAMP_TF));
    expect(chosenGdp).toBeGreaterThan(nextTurnGdp(base, enabledPlayer, 100, RAMP_TF));

    let bestCandidate = -Infinity;
    for (let pct = 0; pct <= 100; pct++) {
      bestCandidate = Math.max(bestCandidate, nextTurnGdp(base, enabledPlayer, pct, RAMP_TF));
    }
    expect(chosenGdp).toBeGreaterThanOrEqual(bestCandidate - 1e-6);
  });

  it('terraforming governor uses the same GDP-optimal ramp-up split', () => {
    const terraformPlayer = player({
      governors_enabled: 1,
      empire_governor: 'terraform',
      terraform_level: 8,
    });
    const base = planet({
      governor: 'inherit',
      environment: 'terran',
      industry: 50,
      population: 8,
    });
    const tf: TurnTerraformingParams = {
      ...RAMP_TF,
      terraformLevel: 8,
      populationFactors: { terran: 1.2, gaia: 1.5 },
    };
    const allocation = computeGovernorAllocation(
      base,
      terraformPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      null,
      tf
    )!;
    const chosenGdp = nextTurnGdp(base, terraformPlayer, allocation.sliders.ecoResources, tf);

    let bestCandidate = -Infinity;
    for (let pct = 0; pct <= 100; pct++) {
      bestCandidate = Math.max(bestCandidate, nextTurnGdp(base, terraformPlayer, pct, tf));
    }
    expect(chosenGdp).toBeGreaterThanOrEqual(bestCandidate - 1e-6);
  });
});

describe('defense governor', () => {
  it('resolves defense target from the scope supplying the governor', () => {
    const empire = player({
      governors_enabled: 1,
      empire_governor: 'defense',
      empire_governor_defense_target: 8,
    });
    expect(
      resolveEffectiveGovernorAssignment(
        { governor: 'inherit', governor_defense_target: 2 },
        { governor: 'inherit', governor_defense_target: 3 },
        empire
      )
    ).toEqual({ governor: 'defense', source: 'empire', defenseTarget: 8 });
    expect(
      resolveEffectiveGovernorAssignment(
        { governor: 'inherit', governor_defense_target: 2 },
        { governor: 'defense', governor_defense_target: 3 },
        empire
      )
    ).toEqual({ governor: 'defense', source: 'system', defenseTarget: 3 });
    expect(
      resolveEffectiveGovernorAssignment(
        { governor: 'defense', governor_defense_target: 2 },
        { governor: 'defense', governor_defense_target: 3 },
        empire
      )
    ).toEqual({ governor: 'defense', source: 'planet', defenseTarget: 2 });
  });

  it('optimizes GDP during ramp-up just like the ship governor', () => {
    const ship = computeGovernorAllocation(
      planet({ governor: 'ship', industry: 50 }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      null,
      RAMP_TF
    );
    const defense = computeGovernorAllocation(
      planet({ governor: 'defense', governor_defense_target: 5, industry: 50 }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      null,
      RAMP_TF
    );
    expect(defense?.sliders).toEqual(ship?.sliders);
    expect(defense?.focus).toBe('industryResources');
  });

  it('builds defenses at max industry, then falls back to ships', () => {
    const building = computeGovernorAllocation(
      planet({
        governor: 'defense',
        governor_defense_target: 5,
        industry: 200,
        defense: 1,
      }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(building?.focus).toBe('defenseResources');
    expect(building?.sliders.defenseResources).toBeGreaterThan(0);
    expect(building?.sliders.shipResources).toBe(0);

    const done = computeGovernorAllocation(
      planet({
        governor: 'defense',
        governor_defense_target: 5,
        industry: 200,
        defense: 5,
      }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(done?.focus).toBe('shipResources');
    expect(done?.sliders.shipResources).toBeGreaterThan(0);
    expect(done?.sliders.defenseResources).toBe(0);

    const zeroTarget = computeGovernorAllocation(
      planet({
        governor: 'defense',
        governor_defense_target: 0,
        industry: 200,
        defense: 0,
      }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(zeroTarget?.focus).toBe('shipResources');
  });
});

describe('resolveEffectivePlanetAllocation', () => {
  it('prefers an active governor over manual slider overrides', () => {
    const allocation = resolveEffectivePlanetAllocation(
      planet({ governor: 'ship', industry: 200 }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      null,
      RAMP_TF,
      {
        sliders: {
          shipResources: 0,
          defenseResources: 0,
          industryResources: 100,
          ecoResources: 0,
          researchResources: 0,
        },
        focus: 'industryResources',
      }
    );
    expect(allocation.governed).toBe(true);
    expect(allocation.governor).toBe('ship');
    expect(allocation.sliders.shipResources).toBeGreaterThan(0);
    expect(allocation.sliders.industryResources).toBe(0);
  });

  it('uses manual sliders when no governor is active', () => {
    const allocation = resolveEffectivePlanetAllocation(
      planet({ governor: 'none' }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      null,
      RAMP_TF,
      {
        sliders: {
          shipResources: 0,
          defenseResources: 0,
          industryResources: 20,
          ecoResources: 0,
          researchResources: 80,
        },
        focus: 'researchResources',
      }
    );
    expect(allocation.governed).toBe(false);
    expect(allocation.focus).toBe('researchResources');
    expect(allocation.sliders.researchResources).toBe(80);
    expect(allocation.sliders.industryResources).toBe(20);
  });
});

describe('waste-free governor allocations', () => {
  it('ship governor caps industry exactly and sends the remainder to ships above 80% population', () => {
    const base = planet({
      governor: 'ship',
      max_pop: 10,
      population: 8,
      industry: 95,
      industryResources: 100,
      ecoResources: 0,
      shipResources: 0,
    });
    const allocation = computeGovernorAllocation(
      base,
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      null,
      RAMP_TF
    )!;
    expect(allocation.sliders.ecoResources).toBeCloseTo(25);
    expect(allocation.sliders.industryResources).toBeCloseTo(31.25);
    expect(allocation.sliders.shipResources).toBeCloseTo(43.75);
    expect(allocation.focus).toBe('shipResources');

    const { planet: projected } = applyTurnToPlanet(
      base,
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      { ...RAMP_TF, sizePopulation: 8 }
    );
    expect(projected.industry).toBeCloseTo(100);
    expect(projected.shipResources).toBeCloseTo(43.75);
  });

  it('ship and defense governors stop excess ecology at the 80% population threshold', () => {
    const base = planet({
      governor: 'ship',
      max_pop: 10,
      population: 8,
      industry: 50,
      industryResources: 100,
      ecoResources: 0,
    });
    const ship = computeGovernorAllocation(
      base,
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      null,
      RAMP_TF
    )!;
    expect(ship.sliders.ecoResources).toBeCloseTo(19.230769);
    expect(ship.sliders.industryResources).toBeCloseTo(80.769231);
    expect(ship.sliders.shipResources).toBe(0);

    const defense = computeGovernorAllocation(
      { ...base, governor: 'defense', governor_defense_target: 5, defense: 5 },
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      null,
      RAMP_TF
    )!;
    expect(defense.sliders.ecoResources).toBeCloseTo(19.230769);
    expect(defense.sliders.industryResources).toBeCloseTo(80.769231);
    expect(defense.sliders.defenseResources).toBe(0);
    expect(defense.sliders.shipResources).toBe(0);
  });

  it('defense governor funds only the remaining defense target and sends the rest to ships', () => {
    const base = planet({
      governor: 'defense',
      governor_defense_target: 5,
      max_pop: 10,
      population: 8,
      industry: 100,
      defense: 4.9,
      industryResources: 100,
      ecoResources: 0,
    });
    const allocation = computeGovernorAllocation(
      base,
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      null,
      RAMP_TF
    )!;
    expect(allocation.sliders.ecoResources).toBeCloseTo(25);
    expect(allocation.sliders.defenseResources).toBeCloseTo(62.5);
    expect(allocation.sliders.shipResources).toBeCloseTo(12.5);
    expect(allocation.focus).toBe('defenseResources');
  });

  it('only the terraform governor spends ecology on terraforming', () => {
    const tf: TurnTerraformingParams = {
      terraformLevel: 8,
      populationFactors: { terran: 1.2, gaia: 1.5 },
      sizePopulation: 8,
      terraformProgress: 0,
      terraformCount: 0,
    };
    const terraformPlayer = player({
      governors_enabled: 1,
      empire_governor: 'none',
      terraform_level: 8,
    });
    const make = (governor: GovernorType) =>
      planet({
        governor,
        environment: 'terran',
        max_pop: 10,
        population: 8,
        industry: 100,
        industryResources: 100,
        terraform_progress: 0,
        terraform_count: 0,
      });

    const shipResult = applyTurnToPlanet(
      make('ship'),
      terraformPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      tf
    );
    const defenseResult = applyTurnToPlanet(
      make('defense'),
      terraformPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      tf
    );
    const terraformResult = applyTurnToPlanet(
      make('terraform'),
      terraformPlayer,
      DEFAULT_PLANET_SPECIALS,
      undefined,
      tf
    );
    expect(shipResult.terraformingGdp).toBe(0);
    expect(shipResult.planet.terraform_progress).toBe(0);
    expect(defenseResult.terraformingGdp).toBe(0);
    expect(defenseResult.planet.terraform_progress).toBe(0);
    expect(terraformResult.terraformingGdp).toBeGreaterThan(0);
    expect(terraformResult.planet.terraform_progress).toBeGreaterThan(0);
  });
});
