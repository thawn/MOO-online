import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import { calculatePlanetStats, calculateResearchOutput, type PlanetSpecialBonus } from './planetStats.js';
import { calculatePopulationGrowth } from './populationGrowth.js';
import { ensureSliderSum, transferFocus, SLIDER_KEYS, type SliderKey } from './sliders.js';
import { applyTerraforming, canTerraform } from './terraforming.js';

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
  populationFactors: PopulationFactorMap,
): number {
  const factor = populationFactors[environment] ?? 1;
  return Math.round(sizePopulation * factor);
}

/**
 * Apply one turn of game rules to a single planet for a given player.
 * Returns the updated planet and accumulated production.
 *
 * Pure function — takes planet/player data, returns new planet state.
 * Ported from PHP Planets::next_turn().
 */
export function applyTurnToPlanet(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  terraforming?: TurnTerraformingParams,
): { planet: Planet; research: number; terraformingGdp: number } {
  ensureSliderSum(planet);

  const tf = terraforming ?? DEFAULT_TERRAFORMING;
  const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
  let terraformingGdp = 0;
  let advancedToGaia = false;
  let p = { ...planet };

  // Track pollution state before eco processing (for auto-switch detection)
  const wasPolluted = p.pollution > 0;

  // Defense accumulation
  p.defense +=
    (p.defenseResources / 100) *
    stats.current_gdp *
    stats.bonus.industry /
    player.defense_cost;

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
        p.population >= 0.8 * p.max_pop &&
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
    p.pollution += Math.abs(surplus_eco) * player.waste;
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
  p.population = calculatePopulationGrowth(
    p.population,
    stats.bonus.pop_growth,
    effective_max_pop,
  );

  // Industry accumulation (capped at max)
  p.industry +=
    (p.industryResources / 100) *
    stats.current_gdp *
    stats.bonus.industry /
    player.industry_cost;

  if (p.industry > stats.max_industry) {
    p.industry = stats.max_industry;
  }

  // Auto-switch focus when max industry is reached — transfer slider values too
  if (p.industry >= stats.max_industry && p.focus === 'industryResources') {
    const empireFocus = player.empire_focus as SliderKey;
    if (SLIDER_KEYS.includes(empireFocus) && empireFocus !== 'industryResources') {
      const oldSliders = {
        shipResources: p.shipResources,
        defenseResources: p.defenseResources,
        industryResources: p.industryResources,
        ecoResources: p.ecoResources,
        researchResources: p.researchResources,
      };
      const transferred = transferFocus(oldSliders, 'industryResources', empireFocus);
      p = {
        ...p,
        focus: empireFocus,
        shipResources: transferred.shipResources,
        defenseResources: transferred.defenseResources,
        industryResources: transferred.industryResources,
        ecoResources: transferred.ecoResources,
        researchResources: transferred.researchResources,
      };
    }
  }

  // Auto-switch focus from eco to empire focus when terraforming is done
  // or pollution has been cleaned — but keep enough eco to stay clean
  // LONG TERM (at max population and max industry, where waste is highest).
  // - terraforming done: planet advanced to gaia, or planet is terran with terraforming active
  // - pollution cleaned: was polluted at start of turn, now clean
  const terraformDone = advancedToGaia
    || (p.environment === 'terran' && tf.terraformLevel > 0);
  const pollutionCleaned = wasPolluted && p.pollution <= 0.001;

  if ((terraformDone || pollutionCleaned) && p.focus === 'ecoResources') {
    const empireFocus = player.empire_focus as SliderKey;
    if (SLIDER_KEYS.includes(empireFocus) && empireFocus !== 'ecoResources') {
      // Calculate eco needed at MAX capacity — worst case where both population
      // and industry are at max, producing the most waste relative to GDP.
      const ipc = player.industry_per_capita * (techBonuses?.['industry_per_capita'] ?? 1);
      const w = player.waste * (techBonuses?.['waste'] ?? 1);
      const wc = player.waste_cost * (techBonuses?.['waste_cost'] ?? 1);

      const maxPop = p.max_pop;
      const maxInd = maxPop * ipc;
      const maxGdp = maxPop * 10 + maxInd;
      const maxCleanCost = maxInd * w * wc;

      const minEcoPct = maxGdp > 0 ? (maxCleanCost / maxGdp) * 100 : 0;

      // If pollution still exists, add 10% safety margin
      const maintenanceEco = p.pollution > 0.001
        ? Math.min(100, minEcoPct * 1.1)
        : minEcoPct;

      // Only switch if there's enough surplus eco to free up
      if (p.ecoResources > maintenanceEco + 0.01 && maintenanceEco < 100) {
        // Subtract maintenance eco from sliders, transfer the rest, then restore maintenance
        const transferable = p.ecoResources - maintenanceEco;
        const oldSliders = {
          shipResources: p.shipResources,
          defenseResources: p.defenseResources,
          industryResources: p.industryResources,
          ecoResources: transferable,
          researchResources: p.researchResources,
        };
        const transferred = transferFocus(oldSliders, 'ecoResources', empireFocus);
        // transferred.ecoResources is 0; the target slider got +transferable
        // Restore maintenance eco
        p = {
          ...p,
          focus: empireFocus,
          shipResources: transferred.shipResources,
          defenseResources: transferred.defenseResources,
          industryResources: transferred.industryResources,
          ecoResources: maintenanceEco,
          researchResources: transferred.researchResources,
        };
      }
    }
  }

  // Research output
  const research = calculateResearchOutput(p, player, planetSpecials, techBonuses);

  return { planet: p, research, terraformingGdp };
}

/**
 * Apply one turn to all planets owned by a player.
 * Returns updated planets and total research production.
 */
export function applyTurnForPlayer(
  planets: Planet[],
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  terraforming?: TurnTerraformingParams,
): { planets: Planet[]; production: TurnProduction } {
  let totalResearch = 0;
  const updatedPlanets: Planet[] = [];

  for (const planet of planets) {
    // Derive per-planet sizePopulation from max_pop / population_factor of current environment
    const factor = terraforming?.populationFactors[planet.environment] ?? 1;
    const planetTf = terraforming
      ? { ...terraforming, sizePopulation: terraforming.sizePopulation || (planet.max_pop / factor) }
      : undefined;
    const { planet: updated, research } = applyTurnToPlanet(planet, player, planetSpecials, techBonuses, planetTf);
    updatedPlanets.push(updated);
    totalResearch += research;
  }

  return {
    planets: updatedPlanets,
    production: { research: totalResearch },
  };
}
