import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import type { Star } from '../types/star.js';
import { calculatePlanetStats, computeMinEcoPct, type PlanetSpecialBonus } from './planetStats.js';
import { applyGovernorToPlanet, resolveEffectiveGovernor } from './governors.js';
import {
  applyPlanetTurnCore,
  calculateTroopCap,
  DEFAULT_TERRAFORMING,
  type TurnTerraformingParams,
} from './planetTurnCore.js';

export type { PopulationFactorMap, TurnTerraformingParams } from './planetTurnCore.js';
export { calculateTroopCap } from './planetTurnCore.js';

export interface TurnProduction {
  research: number;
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
  const tf = terraforming ?? DEFAULT_TERRAFORMING;
  const effectiveGovernor = resolveEffectiveGovernor(planet, star, player);
  const governed = effectiveGovernor !== null;
  const managedPlanet = governed
    ? applyGovernorToPlanet(planet, player, planetSpecials, techBonuses, star, tf)
    : planet;

  return applyPlanetTurnCore(managedPlanet, player, planetSpecials, techBonuses, tf, {
    governed,
    effectiveFocus: star?.system_focus ?? player.empire_focus,
    skipTroopCap: options?.skipTroopCap,
    allowTerraforming: !governed || effectiveGovernor === 'terraform',
  });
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
