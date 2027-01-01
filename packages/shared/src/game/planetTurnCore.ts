import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import {
  calculatePlanetStats,
  calculateResearchOutput,
  effectiveMaxPop,
  effectivePlayerStat,
  rawEffectiveMaxPop,
  type PlanetSpecialBonus,
} from './planetStats.js';
import { calculatePopulationGrowth } from './populationGrowth.js';
import { calculateMaxPop } from '../config/planetSizeClasses.js';
import {
  ensureSliderSum,
  transferFocusWithMinEco,
  getMinEcoPct,
  SLIDER_KEYS,
  type SliderKey,
} from './sliders.js';
import { applyTerraforming, canTerraform } from './terraforming.js';
import {
  ENVIRONMENT_TIERS,
  MIN_POPULATION,
  TERRAFORM_POP_THRESHOLD,
} from '../config/generatedConstants.js';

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
export const DEFAULT_TERRAFORMING: TurnTerraformingParams = {
  terraformLevel: 0,
  populationFactors: {},
  sizePopulation: 0,
  terraformProgress: 0,
  terraformCount: 0,
};

export interface PlanetTurnCoreOptions {
  /** True when sliders were chosen by a governor; suppresses manual auto-switch logic. */
  governed: boolean;
  /** Effective manual focus target fallback. */
  effectiveFocus?: string | null;
  /** When true, skip troop capacity cap. */
  skipTroopCap?: boolean;
  /** When false, surplus ecology cannot be spent on terraforming. */
  allowTerraforming?: boolean;
}

/**
 * Defense spending multiplier for troop capacity and regeneration:
 * 0%→1x, 100%→4x.
 */
export function calculateTroopDefenseMultiplier(planet: Planet): number {
  return 1 + 3 * ((planet.defenseResources ?? 0) / 100);
}

/**
 * Compute the troop capacity for a planet.
 * Applies the defense spending multiplier: 0%→1x, 100%→4x.
 */
export function calculateTroopCap(planet: Planet, player: Player): number {
  return (planet.population ?? 0) * player.troop_factor * calculateTroopDefenseMultiplier(planet);
}

/**
 * Apply one turn of planet mechanics with explicit sliders.
 * This is the pure core used by both the real turn pipeline and governor
 * next-turn projections. It never resolves or applies a governor itself.
 */
export function applyPlanetTurnCore(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses: Record<string, number> | undefined,
  tf: TurnTerraformingParams,
  options: PlanetTurnCoreOptions
): { planet: Planet; research: number; terraformingGdp: number } {
  ensureSliderSum(planet);

  const governed = options.governed;
  const allowTerraforming = options.allowTerraforming ?? true;
  let terraformingGdp = 0;
  let advancedToGaia = false;
  let p = { ...planet };
  const stats = calculatePlanetStats(p, player, planetSpecials, techBonuses);
  const defenseCost = effectivePlayerStat(player, 'defense_cost', techBonuses);
  const wasteCost = effectivePlayerStat(player, 'waste_cost', techBonuses);
  const additionalPopCost = effectivePlayerStat(player, 'additional_pop_cost', techBonuses);
  const wasteFactor = effectivePlayerStat(player, 'waste', techBonuses);

  // Effective auto-switch target: system_focus overrides empire_focus when set
  const effectiveFocus = options.effectiveFocus ?? player.empire_focus;

  // Track pollution state before eco processing (for auto-switch detection)
  const wasPolluted = p.pollution > 0;

  // Defense accumulation
  p.defense += ((p.defenseResources / 100) * stats.current_gdp) / defenseCost;

  // Ecology: surplus or deficit
  const eco_allocation = (p.ecoResources / 100) * stats.current_gdp;
  const surplus_eco = eco_allocation - stats.clean_eco_cost;

  if (surplus_eco > 0) {
    let remaining = surplus_eco;

    // 1. Pollution cleanup first — each pollution unit costs waste_cost GDP to remove
    if (p.pollution > 0) {
      const cleanupGDP = p.pollution * wasteCost;
      if (remaining >= cleanupGDP) {
        p.pollution = 0;
        remaining -= cleanupGDP;
      } else {
        // Not enough for full cleanup — use all surplus
        p.pollution -= remaining / wasteCost;
        if (p.pollution < 0) p.pollution = 0;
        remaining = 0;
      }
    }

    // 2. Remaining surplus goes to terraforming or pop growth
    if (remaining > 0) {
      // Terraforming: when pop >= 80% max_pop and terraforming is possible,
      // surplus_eco goes toward terraform progress instead of population growth.
      if (
        allowTerraforming &&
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
          p.max_pop = calculateMaxPop(tf.sizePopulation, tf.populationFactors[p.environment] ?? 1);
          if (result.environment === 'gaia') {
            advancedToGaia = true;
          }
        }
      } else {
        p.population += remaining / additionalPopCost;
      }
    }
  } else {
    if (ENVIRONMENT_TIERS[p.environment] !== 'harsh') {
      p.pollution += Math.abs(surplus_eco) * wasteFactor;
    }
  }

  // Effective max pop is reduced by pollution
  const effective_max_pop = effectiveMaxPop(p);
  if (rawEffectiveMaxPop(p) < MIN_POPULATION) {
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
  const troopMultiplier = calculateTroopDefenseMultiplier(p);
  const troopCap = calculateTroopCap(p, player);
  const troopRegen = p.population * player.troop_regeneration * troopMultiplier;
  if (options.skipTroopCap) {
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
    p.population >= 0.95 * effectiveMaxPop(p) &&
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
