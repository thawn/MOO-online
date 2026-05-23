import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import { calculatePlanetStats, type PlanetSpecialBonus } from './planetStats.js';
import { calculatePopulationGrowth } from './populationGrowth.js';
import { ensureSliderSum, transferFocus, SLIDER_KEYS, type SliderKey } from './sliders.js';

export interface TurnProduction {
  research: number;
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
): { planet: Planet; research: number } {
  ensureSliderSum(planet);

  const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
  let p = { ...planet };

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
    let popgrowth_eco = surplus_eco;
    if (p.pollution > 0) {
      popgrowth_eco = Math.max(0, surplus_eco - p.pollution);
      p.pollution -= surplus_eco / player.waste_cost;
      if (p.pollution < 0) p.pollution = 0;
    }
    p.population += popgrowth_eco / player.additional_pop_cost;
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

  // Research output (not yet persisted to player — TODO)
  const research =
    (p.researchResources / 100) * stats.current_gdp * stats.bonus.research;

  return { planet: p, research };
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
): { planets: Planet[]; production: TurnProduction } {
  let totalResearch = 0;
  const updatedPlanets: Planet[] = [];

  for (const planet of planets) {
    const { planet: updated, research } = applyTurnToPlanet(planet, player, planetSpecials, techBonuses);
    updatedPlanets.push(updated);
    totalResearch += research;
  }

  return {
    planets: updatedPlanets,
    production: { research: totalResearch },
  };
}
