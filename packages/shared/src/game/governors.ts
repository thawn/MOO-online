import { GOVERNOR_RESEARCH_POP_THRESHOLD } from '../config/generatedConstants.js';
import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import type { Star } from '../types/star.js';
import { calculatePlanetStats, computeMinEcoPct, type PlanetSpecialBonus } from './planetStats.js';
import type { SliderKey, Sliders } from './sliders.js';
import { canTerraform } from './terraforming.js';
import { applyPlanetTurnCore, type TurnTerraformingParams } from './planetTurnCore.js';

export const GOVERNOR_TYPES = ['ship', 'research', 'terraform'] as const;
export type GovernorType = (typeof GOVERNOR_TYPES)[number];

export const GOVERNOR_ASSIGNMENTS = ['inherit', 'none', ...GOVERNOR_TYPES] as const;
export type GovernorAssignment = (typeof GOVERNOR_ASSIGNMENTS)[number];

export function isGovernorType(value: string | null | undefined): value is GovernorType {
  return value != null && (GOVERNOR_TYPES as readonly string[]).includes(value);
}

export function isGovernorAssignment(
  value: string | null | undefined
): value is GovernorAssignment {
  return value != null && (GOVERNOR_ASSIGNMENTS as readonly string[]).includes(value);
}

/** Resolve the active governor for a planet: planet → system → empire. */
export function resolveEffectiveGovernor(
  planet: Pick<Planet, 'governor'>,
  star: Pick<Star, 'governor'> | null | undefined,
  player: Pick<Player, 'empire_governor' | 'governors_enabled'>
): GovernorType | null {
  if ((player.governors_enabled ?? 0) <= 0) return null;

  const resolve = (value: string | null | undefined): GovernorType | 'inherit' | 'none' => {
    if (isGovernorType(value)) return value;
    return value === 'none' ? 'none' : 'inherit';
  };

  const planetValue = resolve(planet.governor);
  if (planetValue !== 'inherit') return planetValue === 'none' ? null : planetValue;

  const systemValue = resolve(star?.governor);
  if (systemValue !== 'inherit') return systemValue === 'none' ? null : systemValue;

  const empireValue = resolve(player.empire_governor);
  return isGovernorType(empireValue) ? empireValue : null;
}

export interface GovernorAllocation {
  governor: GovernorType;
  sliders: Sliders;
  focus: SliderKey;
}

function allocate(
  target: SliderKey,
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>
): Sliders {
  const sliders: Sliders = {
    shipResources: 0,
    defenseResources: 0,
    industryResources: 0,
    ecoResources: 0,
    researchResources: 0,
  };
  if (target === 'ecoResources') {
    sliders.ecoResources = 100;
    return sliders;
  }
  const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
  const minEco = Math.min(100, Math.max(0, computeMinEcoPct(stats)));
  sliders.ecoResources = minEco;
  sliders[target] = Math.max(0, 100 - minEco);
  return sliders;
}

function resolveTerraformingParams(
  planet: Planet,
  player: Player,
  terraforming?: TurnTerraformingParams
): TurnTerraformingParams {
  if (terraforming) return terraforming;
  return {
    terraformLevel: player.terraform_level ?? 0,
    populationFactors: {},
    sizePopulation: 0,
    terraformProgress: planet.terraform_progress ?? 0,
    terraformCount: planet.terraform_count ?? 0,
  };
}

function projectedGdpForSliders(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses: Record<string, number> | undefined,
  tf: TurnTerraformingParams,
  ecoPct: number
): number {
  const candidate: Planet = {
    ...planet,
    shipResources: 0,
    defenseResources: 0,
    industryResources: 100 - ecoPct,
    ecoResources: ecoPct,
    researchResources: 0,
    focus: 'industryResources',
  };
  const { planet: projected } = applyPlanetTurnCore(
    candidate,
    player,
    planetSpecials,
    techBonuses,
    tf,
    { governed: true, effectiveFocus: 'industryResources', skipTroopCap: true }
  );
  return calculatePlanetStats(projected, player, planetSpecials, techBonuses).current_gdp;
}

/**
 * In the industry ramp-up phase, choose the ECO/industry split that maximizes
 * projected GDP after one turn. Ecology is floored at the amount needed to
 * avoid generating new pollution.
 */
function optimizeRampUpSliders(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  terraforming?: TurnTerraformingParams
): Sliders {
  const tf = resolveTerraformingParams(planet, player, terraforming);
  const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
  const minEco = Math.min(100, Math.max(0, computeMinEcoPct(stats)));
  const cache = new Map<number, number>();
  let bestEco = minEco;
  let bestGdp = -Infinity;

  const evaluate = (ecoPct: number) => {
    const rounded = Math.round(ecoPct * 100) / 100;
    let gdp = cache.get(rounded);
    if (gdp === undefined) {
      gdp = projectedGdpForSliders(planet, player, planetSpecials, techBonuses, tf, rounded);
      cache.set(rounded, gdp);
    }
    if (gdp > bestGdp + 1e-9 || (Math.abs(gdp - bestGdp) <= 1e-9 && rounded < bestEco)) {
      bestGdp = gdp;
      bestEco = rounded;
    }
  };

  // Coarse search across integer percentages plus the exact pollution-safe floor.
  evaluate(minEco);
  for (let pct = Math.ceil(minEco); pct <= 100; pct++) evaluate(pct);
  evaluate(100);

  // Refine around the best coarse candidate in 0.01 percentage-point steps.
  const fineStart = Math.max(minEco, bestEco - 1);
  const fineEnd = Math.min(100, bestEco + 1);
  for (let step = Math.ceil(fineStart * 100); step <= Math.floor(fineEnd * 100); step++) {
    evaluate(step / 100);
  }

  const ecoResources = bestEco;
  return {
    shipResources: 0,
    defenseResources: 0,
    industryResources: 100 - ecoResources,
    ecoResources,
    researchResources: 0,
  };
}

function rampUpAllocation(
  governor: GovernorType,
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  terraforming?: TurnTerraformingParams
): GovernorAllocation {
  return {
    governor,
    sliders: optimizeRampUpSliders(planet, player, planetSpecials, techBonuses, terraforming),
    focus: 'industryResources',
  };
}

function shipAllocation(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  terraforming?: TurnTerraformingParams
): GovernorAllocation {
  const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
  const industryCapped = planet.industry >= stats.max_industry;
  if (!industryCapped) {
    return rampUpAllocation('ship', planet, player, planetSpecials, techBonuses, terraforming);
  }
  return {
    governor: 'ship',
    sliders: allocate('shipResources', planet, player, planetSpecials, techBonuses),
    focus: 'shipResources',
  };
}

/** Compute the slider allocation and focus for the planet's effective governor. */
export function computeGovernorAllocation(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  star?: Pick<Star, 'governor'> | null,
  terraforming?: TurnTerraformingParams
): GovernorAllocation | null {
  const governor = resolveEffectiveGovernor(planet, star, player);
  if (!governor) return null;

  if (governor === 'ship') {
    return shipAllocation(planet, player, planetSpecials, techBonuses, terraforming);
  }

  if (governor === 'research') {
    const growing = planet.population <= GOVERNOR_RESEARCH_POP_THRESHOLD * planet.max_pop;
    const target: SliderKey = growing ? 'ecoResources' : 'researchResources';
    return {
      governor,
      sliders: allocate(target, planet, player, planetSpecials, techBonuses),
      focus: target,
    };
  }

  if (!canTerraform(planet.environment, player.terraform_level)) {
    return shipAllocation(planet, player, planetSpecials, techBonuses, terraforming);
  }

  const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
  const industryCapped = planet.industry >= stats.max_industry;
  if (!industryCapped) {
    return rampUpAllocation(governor, planet, player, planetSpecials, techBonuses, terraforming);
  }
  return {
    governor,
    sliders: allocate('ecoResources', planet, player, planetSpecials, techBonuses),
    focus: 'ecoResources',
  };
}

/** Apply a governor allocation to a copy of a planet. */
export function applyGovernorToPlanet(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  star?: Pick<Star, 'governor'> | null,
  terraforming?: TurnTerraformingParams
): Planet {
  const allocation = computeGovernorAllocation(
    planet,
    player,
    planetSpecials,
    techBonuses,
    star,
    terraforming
  );
  if (!allocation) return planet;
  return {
    ...planet,
    ...allocation.sliders,
    focus: allocation.focus,
  };
}
