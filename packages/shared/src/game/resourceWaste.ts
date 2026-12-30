import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import type { PlanetSpecialBonus } from './planetStats.js';
import type { ShipBuildQueueItem, ShipHullSize, ShipComponent } from '../types/ship.js';
import type { ApiResearchState } from '../types/api.js';
import type { TechCategory as ResearchCategory } from '../types/tech.js';
import type { SliderKey } from './sliders.js';
import { calculatePlanetStats, computeMinEcoPct, effectiveMaxPop } from './planetStats.js';
import { canTerraform } from './terraforming.js';
import { computeShipCost } from '../config/shipComponents.js';

/**
 * A warning about resources that will be wasted this turn.
 */
export interface WasteWarning {
  /** Specific type of waste being warned about. */
  type:
    | 'industry-max'
    | 'ship-no-queue'
    | 'ship-excess'
    | 'eco-drain'
    | 'research-no-tech'
    | 'pollution-accumulation';
  /** Planet owning the wasted resource (undefined for star-level or research-level). */
  planetId?: number;
  /** Planet name for display. */
  planetName?: string;
  /** Star system where the waste occurs. */
  starId?: number;
  /** Slider to highlight in the planet panel. */
  sliderKey?: SliderKey;
  /** Research category to highlight in the research modal. */
  researchCategory?: ResearchCategory;
  /** Human-readable message. */
  message: string;
  /** Amount of GDP / PP / research being wasted. */
  wastedAmount: number;
  /** Suggested slider value to fix the waste (for eco-related warnings). */
  suggestedFixValue?: number;
  /** True when the allocation is controlled by a governor and cannot be fixed manually. */
  governed?: boolean;
}

/**
 * Parameters needed to detect resource waste for a player's empire.
 */
export interface WasteDetectionParams {
  /** All owned planets with their current slider state. */
  planets: Planet[];
  /** Current player data. */
  player: Player;
  /** Planet specials for bonus calculation. */
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>;
  /** Build queues keyed by star_id. */
  buildQueues: Record<string, ShipBuildQueueItem[]>;
  /** Current research state. */
  research: ApiResearchState;
  /** Tech-derived bonuses. */
  techBonuses?: Record<string, number>;
  /** Hull size configs for ship cost calculation. */
  hullSizes: ShipHullSize[];
  /** Component configs for ship cost calculation. */
  shipComponents: ShipComponent[];
  /** Planet ids whose allocation is currently controlled by a governor. */
  governedPlanetIds?: ReadonlySet<number>;
}

/**
 * Detect resources that will be partially or fully wasted this turn.
 *
 * Checks for:
 * - Industry at max capacity (industryResources allocation goes to waste)
 * - Ship production with no build queue (shipResources allocation goes to waste)
 * - Excess ship production beyond what the queue needs
 * - Excess ecology at near-max population with no pollution or terraforming
 * - Research allocated to categories with no tech selected
 *
 * Returns an array of warnings (may be empty). Sorted by severity:
 * planet-level first, then star-level, then research-level.
 */
export function detectResourceWaste(params: WasteDetectionParams): WasteWarning[] {
  const {
    planets,
    player,
    planetSpecials,
    buildQueues,
    research,
    techBonuses,
    hullSizes,
    shipComponents,
    governedPlanetIds,
  } = params;

  const warnings: WasteWarning[] = [];
  const tfLevel = player.terraform_level;

  const isGoverned = (planetId: number) => governedPlanetIds?.has(planetId) || undefined;

  for (const planet of planets) {
    const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);

    // Check industry at max
    if (planet.industry >= stats.max_industry && planet.industryResources > 0.1) {
      const wasted = (planet.industryResources / 100) * stats.current_gdp;
      warnings.push({
        type: 'industry-max',
        planetId: planet.id,
        planetName: planet.name ?? `Planet #${planet.id}`,
        starId: planet.star_id,
        sliderKey: 'industryResources',
        message: `${planet.name ?? 'Planet'} industry is at max — ${wasted.toFixed(0)} GDP wasted on industry this turn.`,
        wastedAmount: wasted,
        governed: isGoverned(planet.id),
      });
    }

    // Check pollution accumulation: only warn when surplus_eco is strictly negative
    // (i.e. pollution will actually increase). When surplus_eco >= 0, pollution either
    // stays the same (exactly 0) or gets cleaned up — no warning in those cases.
    const ecoAllocation = (planet.ecoResources / 100) * stats.current_gdp;
    const surplusEco = ecoAllocation - stats.clean_eco_cost;
    if (surplusEco < -0.001) {
      const minEcoPct = computeMinEcoPct(stats);
      const pollutionGenerated = Math.abs(surplusEco) * player.waste;
      warnings.push({
        type: 'pollution-accumulation',
        planetId: planet.id,
        planetName: planet.name ?? `Planet #${planet.id}`,
        starId: planet.star_id,
        sliderKey: 'ecoResources',
        message: `${planet.name ?? 'Planet'} ecology below ${minEcoPct.toFixed(1)}% — will accumulate ${pollutionGenerated.toFixed(1)} pollution this turn.`,
        wastedAmount: pollutionGenerated,
        suggestedFixValue: minEcoPct,
        governed: isGoverned(planet.id),
      });
    }

    // Check eco drain: near max pop, no pollution, no terraforming possible
    const popNearMax = planet.population >= 0.95 * effectiveMaxPop(planet);
    const noPollution = planet.pollution <= 0.001;
    const noTerraforming = tfLevel <= 0 || !canTerraform(planet.environment, tfLevel);

    if (popNearMax && noPollution && noTerraforming) {
      const minEco = computeMinEcoPct(stats);
      // Only warn when eco exceeds minimum by a meaningful margin (1+ percentage
      // points).  This aligns with the pollution warning which fires when eco is
      // below minEcoPct — the waste warning should not nag the user for being
      // only barely above the threshold.
      if (planet.ecoResources > minEco + 1) {
        const excessPct = planet.ecoResources - minEco;
        const wasted = (excessPct / 100) * stats.current_gdp;
        if (wasted > 0.5) {
          warnings.push({
            type: 'eco-drain',
            planetId: planet.id,
            planetName: planet.name ?? `Planet #${planet.id}`,
            starId: planet.star_id,
            sliderKey: 'ecoResources',
            message: `${planet.name ?? 'Planet'} near max pop — ${excessPct.toFixed(0)}% excess ecology (${wasted.toFixed(0)} GDP) drained this turn.`,
            wastedAmount: wasted,
            suggestedFixValue: minEco,
            governed: isGoverned(planet.id),
          });
        }
      }
    }
  }

  // Ship production waste check per star
  const starsWithProduction = new Map<number, { planets: Planet[]; totalOutput: number }>();

  for (const planet of planets) {
    if (planet.shipResources <= 0.1) continue;
    const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
    const output = (planet.shipResources / 100) * stats.current_gdp;
    if (output <= 0) continue;

    const entry = starsWithProduction.get(planet.star_id);
    if (entry) {
      entry.planets.push(planet);
      entry.totalOutput += output;
    } else {
      starsWithProduction.set(planet.star_id, {
        planets: [planet],
        totalOutput: output,
      });
    }
  }

  for (const [starIdStr, { planets: starPlanets, totalOutput }] of starsWithProduction) {
    const queue = buildQueues[starIdStr] ?? [];

    if (queue.length === 0) {
      // All ship production is wasted
      const planetName =
        starPlanets.length === 1
          ? (starPlanets[0].name ?? 'Planet')
          : `${starPlanets.length} planets`;
      warnings.push({
        type: 'ship-no-queue',
        starId: Number(starIdStr),
        sliderKey: 'shipResources',
        message: `No ships queued at ${planetName} — ${totalOutput.toFixed(0)} PP wasted this turn.`,
        wastedAmount: totalOutput,
      });
    } else {
      // If a repeat marker or trade goods generator is in the queue, any excess
      // production is consumed (repeat spawns more ships, trade goods converts PP
      // to credits).  Do not warn about ship-excess in these cases.
      const hasRepeatOrTradeGoods = queue.some((item) => item.is_repeat || item.is_trade_goods);
      if (hasRepeatOrTradeGoods) continue;

      // Check for excess production beyond what the queue needs
      let remainingNeed = 0;
      for (const item of queue) {
        const design = item.design;
        const totalCost =
          item.total_cost ??
          (design
            ? computeShipCost(design.hull_size, design.components, hullSizes, shipComponents)
            : 0);
        const remaining = Math.max(0, totalCost - item.production_points_invested);
        remainingNeed += remaining;
        if (totalOutput <= remainingNeed) break;
      }
      const excess = Math.max(0, totalOutput - remainingNeed);
      if (excess > 1) {
        warnings.push({
          type: 'ship-excess',
          starId: Number(starIdStr),
          sliderKey: 'shipResources',
          message: `Excess ship production at star #${starIdStr} — ${excess.toFixed(0)} PP wasted this turn.`,
          wastedAmount: excess,
        });
      }
    }
  }

  // Research waste: allocation to a category with no target level (already maxed or nothing selected)
  const catKeys = [
    'industry',
    'research',
    'defense',
    'planetology',
    'propulsion',
    'sociology',
  ] as const;
  for (const cat of catKeys) {
    const allocPct = research.allocation[cat] ?? 0;
    if (allocPct <= 0 || research.researchPerTurn <= 0) continue;
    const currentLevel = research.currentLevels[cat] ?? 0;
    const maxLevel = research.maxLevels[cat] ?? 0;
    const categoryTechs = research.categoryTechs[cat];
    const maxAvailableLevel = categoryTechs
      ? (categoryTechs[categoryTechs.length - 1]?.level ?? 0)
      : 0;
    if (!currentLevel || (maxLevel >= maxAvailableLevel && maxAvailableLevel > 0)) {
      const wastedResearch = (allocPct / 100) * research.researchPerTurn;
      warnings.push({
        type: 'research-no-tech',
        researchCategory: cat,
        message: `${cat.charAt(0).toUpperCase() + cat.slice(1)} research allocated (${allocPct.toFixed(0)}%) but no tech level to research — ${wastedResearch.toFixed(1)} research/turn wasted.`,
        wastedAmount: wastedResearch,
      });
    }
  }

  return warnings;
}
