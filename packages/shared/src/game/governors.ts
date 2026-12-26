import { GOVERNOR_RESEARCH_POP_THRESHOLD } from '../config/generatedConstants.js';
import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import type { Star } from '../types/star.js';
import { calculatePlanetStats, computeMinEcoPct, type PlanetSpecialBonus } from './planetStats.js';
import type { SliderKey, Sliders } from './sliders.js';
import { canTerraform } from './terraforming.js';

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

function shipAllocation(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>
): GovernorAllocation {
  const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
  const industryCapped = planet.industry >= stats.max_industry;
  const target: SliderKey = industryCapped ? 'shipResources' : 'industryResources';
  return {
    governor: 'ship',
    sliders: allocate(target, planet, player, planetSpecials, techBonuses),
    focus: target,
  };
}

/** Compute the slider allocation and focus for the planet's effective governor. */
export function computeGovernorAllocation(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  star?: Pick<Star, 'governor'> | null
): GovernorAllocation | null {
  const governor = resolveEffectiveGovernor(planet, star, player);
  if (!governor) return null;

  if (governor === 'ship') {
    return shipAllocation(planet, player, planetSpecials, techBonuses);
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
    return shipAllocation(planet, player, planetSpecials, techBonuses);
  }

  const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
  const industryCapped = planet.industry >= stats.max_industry;
  const target: SliderKey = industryCapped ? 'ecoResources' : 'industryResources';
  return {
    governor,
    sliders: allocate(target, planet, player, planetSpecials, techBonuses),
    focus: target,
  };
}

/** Apply a governor allocation to a copy of a planet. */
export function applyGovernorToPlanet(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  star?: Pick<Star, 'governor'> | null
): Planet {
  const allocation = computeGovernorAllocation(planet, player, planetSpecials, techBonuses, star);
  if (!allocation) return planet;
  return {
    ...planet,
    ...allocation.sliders,
    focus: allocation.focus,
  };
}
