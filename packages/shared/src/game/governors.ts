import { GOVERNOR_RESEARCH_POP_THRESHOLD } from '../config/generatedConstants.js';
import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import { calculatePlanetStats, computeMinEcoPct, type PlanetSpecialBonus } from './planetStats.js';
import { SLIDER_KEYS, type SliderKey, type Sliders } from './sliders.js';
import { canTerraform } from './terraforming.js';
import { applyPlanetTurnCore, type TurnTerraformingParams } from './planetTurnCore.js';

export const GOVERNOR_TYPES = ['ship', 'defense', 'research', 'terraform'] as const;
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

export interface PlanetGovernorSource {
  governor?: string;
  governor_defense_target?: number;
}

export interface StarGovernorSource {
  governor?: string;
  governor_defense_target?: number;
}

export interface PlayerGovernorSource {
  empire_governor?: string;
  empire_governor_defense_target?: number;
  governors_enabled?: number;
}

export interface EffectiveGovernor {
  governor: GovernorType;
  source: 'planet' | 'system' | 'empire';
  defenseTarget: number;
}

function normalizeDefenseTarget(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1;
  return Math.max(0, value);
}

/** Resolve the active governor and its source/target: planet → system → empire. */
export function resolveEffectiveGovernorAssignment(
  planet: PlanetGovernorSource,
  star: StarGovernorSource | null | undefined,
  player: PlayerGovernorSource
): EffectiveGovernor | null {
  if ((player.governors_enabled ?? 0) <= 0) return null;

  const resolve = (value: string | null | undefined): GovernorType | 'inherit' | 'none' => {
    if (isGovernorType(value)) return value;
    return value === 'none' ? 'none' : 'inherit';
  };

  const planetValue = resolve(planet.governor);
  if (planetValue !== 'inherit') {
    if (planetValue === 'none') return null;
    return {
      governor: planetValue,
      source: 'planet',
      defenseTarget: normalizeDefenseTarget(planet.governor_defense_target),
    };
  }

  const systemValue = resolve(star?.governor);
  if (systemValue !== 'inherit') {
    if (systemValue === 'none') return null;
    return {
      governor: systemValue,
      source: 'system',
      defenseTarget: normalizeDefenseTarget(star?.governor_defense_target),
    };
  }

  const empireValue = resolve(player.empire_governor);
  if (!isGovernorType(empireValue)) return null;
  return {
    governor: empireValue,
    source: 'empire',
    defenseTarget: normalizeDefenseTarget(player.empire_governor_defense_target),
  };
}

/** Resolve the active governor type for a planet: planet → system → empire. */
export function resolveEffectiveGovernor(
  planet: PlanetGovernorSource,
  star: StarGovernorSource | null | undefined,
  player: PlayerGovernorSource
): GovernorType | null {
  return resolveEffectiveGovernorAssignment(planet, star, player)?.governor ?? null;
}

export interface GovernorAllocation {
  governor: GovernorType;
  sliders: Sliders;
  focus: SliderKey;
}

export interface EffectivePlanetAllocation {
  sliders: Sliders;
  focus: SliderKey;
  governor: GovernorType | null;
  governed: boolean;
}

export interface ManualPlanetAllocation {
  sliders: Sliders;
  focus?: string | null;
}

/** Copy the sliders from a planet row into a standalone slider object. */
export function getPlanetSliders(planet: Planet): Sliders {
  return {
    shipResources: planet.shipResources,
    defenseResources: planet.defenseResources,
    industryResources: planet.industryResources,
    ecoResources: planet.ecoResources,
    researchResources: planet.researchResources,
  };
}

function normalizeFocus(value: string | null | undefined): SliderKey {
  return SLIDER_KEYS.includes(value as SliderKey) ? (value as SliderKey) : 'industryResources';
}

/** Build terraforming parameters from planet, player, and config lookup tables. */
export function planetTerraformingParams(
  planet: Planet,
  player: Player,
  populationFactors: Record<string, number>,
  planetSizes: ReadonlyArray<{ size: string; population: number }>
): TurnTerraformingParams {
  return {
    terraformLevel: player.terraform_level ?? 0,
    populationFactors,
    sizePopulation: planetSizes.find((size) => size.size === planet.size)?.population ?? 8,
    terraformProgress: planet.terraform_progress ?? 0,
    terraformCount: planet.terraform_count ?? 0,
  };
}

/**
 * Resolve the allocation that drives the planet this turn: the active governor's
 * allocation when one applies, otherwise the provided manual sliders/focus or
 * the values stored on the planet.
 */
export function resolveEffectivePlanetAllocation(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses: Record<string, number> | undefined,
  star: StarGovernorSource | null | undefined,
  terraforming: TurnTerraformingParams | undefined,
  manual?: ManualPlanetAllocation
): EffectivePlanetAllocation {
  const allocation = computeGovernorAllocation(
    planet,
    player,
    planetSpecials,
    techBonuses,
    star,
    terraforming
  );
  if (allocation) {
    return {
      sliders: allocation.sliders,
      focus: allocation.focus,
      governor: allocation.governor,
      governed: true,
    };
  }
  return {
    sliders: manual?.sliders ? { ...manual.sliders } : getPlanetSliders(planet),
    focus: normalizeFocus(manual?.focus ?? planet.focus),
    governor: null,
    governed: false,
  };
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

function finalShipAllocation(
  governor: GovernorType,
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>
): GovernorAllocation {
  return {
    governor,
    sliders: allocate('shipResources', planet, player, planetSpecials, techBonuses),
    focus: 'shipResources',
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
  return finalShipAllocation('ship', planet, player, planetSpecials, techBonuses);
}

function defenseAllocation(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  defenseTarget: number,
  techBonuses?: Record<string, number>,
  terraforming?: TurnTerraformingParams
): GovernorAllocation {
  const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
  const industryCapped = planet.industry >= stats.max_industry;
  if (!industryCapped) {
    return rampUpAllocation('defense', planet, player, planetSpecials, techBonuses, terraforming);
  }
  if (planet.defense < defenseTarget) {
    return {
      governor: 'defense',
      sliders: allocate('defenseResources', planet, player, planetSpecials, techBonuses),
      focus: 'defenseResources',
    };
  }
  return finalShipAllocation('defense', planet, player, planetSpecials, techBonuses);
}

/** Compute the slider allocation and focus for the planet's effective governor. */
export function computeGovernorAllocation(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  star?: StarGovernorSource | null,
  terraforming?: TurnTerraformingParams
): GovernorAllocation | null {
  const effective = resolveEffectiveGovernorAssignment(planet, star, player);
  if (!effective) return null;
  const governor = effective.governor;

  if (governor === 'ship') {
    return shipAllocation(planet, player, planetSpecials, techBonuses, terraforming);
  }

  if (governor === 'defense') {
    return defenseAllocation(
      planet,
      player,
      planetSpecials,
      effective.defenseTarget,
      techBonuses,
      terraforming
    );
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
  star?: StarGovernorSource | null,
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
