import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import type { PlanetSpecialBonus } from './planetStats.js';
import { applyTurnToPlanet } from './turnSimulation.js';
import { canTerraform } from './terraforming.js';

/**
 * Estimate how many turns until the next terraforming advancement,
 * given current slider allocations. Returns 0 if already at gaia or terraforming
 * is not possible. Returns -1 if more than `maxTurns` (default 100) iterations
 * are needed.
 */
export function estimateTerraformingTurns(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  populationFactors: Record<string, number>,
  sizePopulation: number,
  terraformLevel: number,
  techBonuses?: Record<string, number>,
  maxTurns = 100
): number {
  if (terraformLevel <= 0 || planet.environment === 'gaia') return 0;
  if (!canTerraform(planet.environment, terraformLevel)) return 0;

  const tf = {
    terraformLevel,
    populationFactors,
    sizePopulation,
    terraformProgress: planet.terraform_progress,
    terraformCount: planet.terraform_count,
  };

  let p: Planet = { ...planet };
  for (let i = 1; i <= maxTurns; i++) {
    const result = applyTurnToPlanet(p, player, planetSpecials, techBonuses, tf);
    if (result.planet.environment !== p.environment) return i;
    p = result.planet;
    // Update terraforming params with latest progress/count for next iteration
    tf.terraformProgress = p.terraform_progress;
    tf.terraformCount = p.terraform_count;
  }
  return -1;
}
