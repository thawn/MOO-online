import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import type { Star } from '../types/star.js';
import {
  calculatePlanetStats,
  calculateResearchOutput,
  computeMinEcoPct,
  type PlanetSpecialBonus,
} from './planetStats.js';
import { calculatePopulationGrowth } from './populationGrowth.js';
import {
  ensureSliderSum,
  transferFocusWithMinEco,
  getMinEcoPct,
  SLIDER_KEYS,
  type SliderKey,
} from './sliders.js';
import { applyTerraforming, canTerraform } from './terraforming.js';
import { applyGovernorToPlanet, resolveEffectiveGovernor } from './governors.js';
import { ENVIRONMENT_TIERS, TERRAFORM_POP_THRESHOLD } from '../config/generatedConstants.js';

export interface TurnProduction {
  research: number;
}

/** Population factor map: environment name → factor (from planet_environments). */
export type PopulationFactorMap = Record<string, number>;

export interface TurnTerraformingParams {
  /** Player's terraform level (0 = disabled). */
  terraformLevel: number;
  /** Maps environment name → population_factor. */
  populationFactors: PopulationFactorMap;
  /** The planet's size population base (from planet_sizes). */
  sizePopulation: number;
  /** Current terraform progress on the planet. */
  terraformProgress: number;
  /** How many times this planet has been terraformed. */
  terraformCount: number;
}

/** Default params when terraforming is not applicable. */
const DEFAULT_TERRAFORMING: TurnTerraformingParams = {
  terraformLevel: 0,
  populationFactors: {},
  sizePopulation: 0,
  terraformProgress: 0,
  terraformCount: 0,
};

/**
 * Recalculate max_pop for a planet based on its size and environment.
 */
function recalculateMaxPop(
  sizePopulation: number,
  environment: string,
  populationFactors: PopulationFactorMap
): number {
  const factor = populationFactors[environment] ?? 1;
  return Math.max(0.1, Math.round(sizePopulation * factor * 10) / 10);
}

/**
 * Compute the troop capacity for a planet.
 * Applies the defense spending multiplier: 0%→1x, 100%→4x.
 */
export function calculateTroopCap(planet: Planet, player: Player): number {
  const troopMultiplier = 1 + 3 * ((planet.defenseResources ?? 0) / 100);
  return (planet.population ?? 0) * player.troop_factor * troopMultiplier;
}

/**
 * Apply one turn of game rules to a single planet for a given player.
 * Returns the updated planet and accumulated production.
 *
 * Pure function — takes planet/player data, returns new planet state.
 * Ported from PHP Planets::next_turn().
 *
 * @param options.skipTroopCap - When true, skip the troop capacity cap so
 *   excess troops remain available for ship production before being discarded.
 */
export function applyTurnToPlanet(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  terraforming?: TurnTerraformingParams,
  star?: Star | null,
  options?: { skipTroopCap?: boolean }
): { planet: Planet; research: number; terraformingGdp: number } {
  const governed = resolveEffectiveGovernor(planet, star, player) !== null;
  const managedPlanet = governed
    ? applyGovernorToPlanet(planet, player, planetSpecials, techBonuses, star)
    : planet;

  ensureSliderSum(managedPlanet);

  const tf = terraforming ?? DEFAULT_TERRAFORMING;
  let terraformingGdp = 0;
  let advancedToGaia = false;
  let p = { ...managedPlanet };
  const stats = calculatePlanetStats(p, player, planetSpecials, techBonuses);

  // Effective auto-switch target: system_focus overrides empire_focus when set
  const effectiveFocus = star?.system_focus ?? player.empire_focus;

  // Track pollution state before eco processing (for auto-switch detection)
  const wasPolluted = p.pollution > 0;

  // Defense accumulation
  p.defense += ((p.defenseResources / 100) * stats.current_gdp) / player.defense_cost;

  // Ecology: surplus or deficit
  const eco_allocation = (p.ecoResources / 100) * stats.current_gdp;
  const surplus_eco = eco_allocation - stats.clean_eco_cost;

  if (surplus_eco > 0) {
    let remaining = surplus_eco;

    // 1. Pollution cleanup first — each pollution unit costs waste_cost GDP to remove
    if (p.pollution > 0) {
      const cleanupGDP = p.pollution * player.waste_cost;
      if (remaining >= cleanupGDP) {
        p.pollution = 0;
        remaining -= cleanupGDP;
      } else {
        // Not enough for full cleanup — use all surplus
        p.pollution -= remaining / player.waste_cost;
        if (p.pollution < 0) p.pollution = 0;
        remaining = 0;
      }
    }

    // 2. Remaining surplus goes to terraforming or pop growth
    if (remaining > 0) {
      // Terraforming: when pop >= 80% max_pop and terraforming is possible,
      // surplus_eco goes toward terraform progress instead of population growth.
      if (
        p.population >= TERRAFORM_POP_THRESHOLD * p.max_pop &&
        tf.terraformLevel > 0 &&
        canTerraform(p.environment, tf.terraformLevel)
      ) {
        terraformingGdp = remaining;
        const result = applyTerraforming(
          p.environment,
          p.terraform_progress ?? tf.terraformProgress,
          p.terraform_count ?? tf.terraformCount,
          remaining,
          tf.terraformLevel,
          tf.sizePopulation
        );

        p.terraform_progress = result.terraformProgress;
        p.terraform_count = result.terraformCount;

        if (result.advanced) {
          p.environment = result.environment;
          p.max_pop = recalculateMaxPop(tf.sizePopulation, p.environment, tf.populationFactors);
          if (result.environment === 'gaia') {
            advancedToGaia = true;
          }
        }
      } else {
        p.population += remaining / player.additional_pop_cost;
      }
    }
  } else {
    if (ENVIRONMENT_TIERS[p.environment] !== 'harsh') {
      p.pollution += Math.abs(surplus_eco) * player.waste;
    }
  }

  // Effective max pop is reduced by pollution
  let effective_max_pop = p.max_pop - p.pollution / 10;
  if (effective_max_pop < 0.1) {
    effective_max_pop = 0.1;
    // Force eco priority when planet is critically polluted
    p.shipResources = 0;
    p.defenseResources = 0;
    p.industryResources = 0;
    p.ecoResources = 100;
    p.researchResources = 0;
  }

  // Population growth
  p.population = calculatePopulationGrowth(p.population, stats.bonus.pop_growth, effective_max_pop);

  // Troop production: defense spending boosts both regen rate and capacity cap.
  // Uses post-growth population so cap expands as population grows.
  // multiplier = 1 + 3 * (defenseResources / 100), so 0%→1x, 100%→4x
  const troopMultiplier = 1 + 3 * ((p.defenseResources ?? 0) / 100);
  const troopCap = p.population * player.troop_factor * troopMultiplier;
  const troopRegen = p.population * player.troop_regeneration * troopMultiplier;
  if (options?.skipTroopCap) {
    p.troops = (p.troops ?? 0) + troopRegen;
  } else {
    p.troops = Math.min(troopCap, (p.troops ?? 0) + troopRegen);
  }

  // Industry accumulation (capped at max)
  p.industry += ((p.industryResources / 100) * stats.current_gdp) / player.industry_cost;

  if (p.industry > stats.max_industry) {
    p.industry = stats.max_industry;
  }

  // Auto-switch helper: transfer focus, keeping minEco on ecoResources
  function autoSwitch(to: SliderKey) {
    if (!governed && SLIDER_KEYS.includes(to) && to !== p.focus) {
      const minEco = getMinEcoPct(
        p.max_pop,
        player.industry_per_capita,
        player.waste,
        player.waste_cost,
        techBonuses,
        p.pollution > 0.001 ? 0.1 : 0
      );
      const oldSliders = {
        shipResources: p.shipResources,
        defenseResources: p.defenseResources,
        industryResources: p.industryResources,
        ecoResources: p.ecoResources,
        researchResources: p.researchResources,
      };
      const transferred = transferFocusWithMinEco(oldSliders, p.focus as SliderKey, to, minEco);
      if (transferred[p.focus as SliderKey] !== oldSliders[p.focus as SliderKey]) {
        p = {
          ...p,
          focus: to,
          ...transferred,
        };
      }
    }
  }

  // Auto-switch focus when max industry is reached
  if (p.industry >= stats.max_industry && p.focus === 'industryResources') {
    autoSwitch(effectiveFocus as SliderKey);
  }

  // Auto-switch focus from eco when terraforming is done or pollution cleaned
  // - terraforming done: planet advanced to gaia, or planet is terran with terraforming active
  // - pollution cleaned: was polluted at start of turn, now clean
  const terraformDone =
    advancedToGaia ||
    (p.environment === 'terran' &&
      p.terraform_count > 0 &&
      !canTerraform('terran', tf.terraformLevel));
  const pollutionCleaned = wasPolluted && p.pollution <= 0.001;

  if (
    (terraformDone || (pollutionCleaned && !canTerraform(p.environment, tf.terraformLevel))) &&
    p.focus === 'ecoResources'
  ) {
    autoSwitch(effectiveFocus as SliderKey);
  }

  // Drain excess eco when population is near max, no pollution, and no terraforming possible.
  // Moves surplus eco to the planet's production focus. If focus is eco, switches to empire_focus.
  if (
    !governed &&
    p.population >= 0.95 * p.max_pop &&
    p.pollution <= 0.001 &&
    !canTerraform(p.environment, tf.terraformLevel)
  ) {
    const minEcoDrain = getMinEcoPct(
      p.max_pop,
      player.industry_per_capita,
      player.waste,
      player.waste_cost,
      techBonuses
    );
    if (p.ecoResources > minEcoDrain) {
      let targetFocus: SliderKey | null = null;
      if (p.focus === 'ecoResources') {
        if (
          SLIDER_KEYS.includes(effectiveFocus as SliderKey) &&
          effectiveFocus !== 'ecoResources'
        ) {
          targetFocus = effectiveFocus as SliderKey;
        }
      }
      if (!targetFocus) {
        const currentFocus = p.focus as SliderKey;
        if (currentFocus !== 'ecoResources' && SLIDER_KEYS.includes(currentFocus)) {
          targetFocus = currentFocus;
        }
      }
      if (targetFocus) {
        if (p.focus === 'ecoResources') {
          autoSwitch(targetFocus);
        } else {
          const surplus = p.ecoResources - minEcoDrain;
          const target = targetFocus;
          p = {
            ...p,
            ecoResources: minEcoDrain,
            [target]: p[target] + surplus,
          };
        }
      }
    }
  }

  // Research output
  const research = calculateResearchOutput(p, player, planetSpecials, techBonuses);

  return { planet: p, research, terraformingGdp };
}

export interface DefenseTurnProjection {
  troops: number;
  defense: number;
}

/**
 * Project a planet's troops and defense after one turn where the owner puts
 * all remaining resources into defense while keeping enough ecology spending
 * to prevent pollution. Mirrors the real turn pipeline, including population
 * growth, defense accumulation, troop regeneration, and the final troop cap.
 */
export function projectPlanetDefenseAfterTurn(
  planet: Planet,
  defender: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  star?: Star | null
): DefenseTurnProjection {
  const stats = calculatePlanetStats(planet, defender, planetSpecials, techBonuses);
  const minEco = Math.min(100, Math.max(0, computeMinEcoPct(stats)));
  const defenseResources = Math.max(0, 100 - minEco);

  const defenseFocusedPlanet: Planet = {
    ...planet,
    troops: planet.troops ?? 0,
    defense: planet.defense ?? 0,
    shipResources: 0,
    defenseResources,
    industryResources: 0,
    ecoResources: minEco,
    researchResources: 0,
  };

  const { planet: projected } = applyTurnToPlanet(
    defenseFocusedPlanet,
    defender,
    planetSpecials,
    techBonuses,
    undefined,
    star,
    { skipTroopCap: true }
  );

  return {
    troops: Math.min(calculateTroopCap(projected, defender), projected.troops ?? 0),
    defense: projected.defense,
  };
}

/**
 * Apply one turn to all planets owned by a player.
 * Returns updated planets and total research production.
 *
 * @param starsById - Optional map from star_id → Star, used to resolve system_focus overrides.
 * @param options.skipTroopCap - When true, skip the troop capacity cap so
 *   excess troops remain available for ship production before being discarded.
 */
export function applyTurnForPlayer(
  planets: Planet[],
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  terraforming?: TurnTerraformingParams,
  starsById?: ReadonlyMap<number, Star>,
  options?: { skipTroopCap?: boolean }
): { planets: Planet[]; production: TurnProduction } {
  let totalResearch = 0;
  const updatedPlanets: Planet[] = [];

  for (const planet of planets) {
    // Derive per-planet sizePopulation from max_pop / population_factor of current environment
    const factor = terraforming?.populationFactors[planet.environment] ?? 1;
    const planetTf = terraforming
      ? { ...terraforming, sizePopulation: terraforming.sizePopulation || planet.max_pop / factor }
      : undefined;
    const star = starsById?.get(planet.star_id) ?? null;
    const { planet: updated, research } = applyTurnToPlanet(
      planet,
      player,
      planetSpecials,
      techBonuses,
      planetTf,
      star,
      options
    );
    updatedPlanets.push(updated);
    totalResearch += research;
  }

  return {
    planets: updatedPlanets,
    production: { research: totalResearch },
  };
}
