/**
 * Terraforming helpers.
 *
 * Terraforming improves a planet's environment one step at a time.
 * Cost per step: TERRAFORM_BASE_COST + (terraform_count * TERRAFORM_STEP_COST),
 * values from game_config table (single source of truth in schema.sql).
 * terraform_count tracks how many times THIS planet has been terraformed.
 *
 * terraform_level on the player determines the worst environment that
 * can be terraformed:
 *   level 1 — minimal and better
 *   level 2 — barren and better
 *   level 3 — tundra and better
 *   level 4 — dead and better
 *   level 5 — inferno and better
 *   level 6 — toxic and better
 *   level 7 — radiated and better (all)
 *
 * Terraforming only activates when population >= 80% of max_pop.
 * ECO surplus (after pollution cleanup) accumulates toward terraform_progress.
 * When progress >= cost, the environment advances one step, count bumps,
 * and progress keeps its overflow.
 */

import {
  ENVIRONMENTS,
  TERRAFORM_LEVEL_WORST_ENV,
  TERRAFORM_BASE_COST,
  TERRAFORM_STEP_COST,
  TERRAFORM_POP_THRESHOLD,
  TERRAFORM_BASE_POP,
  type Environment,
} from '../config/generatedConstants.js';
/** Ordered worst -> best. Derived from planet_environments.terraform_order */
export type { Environment } from '../config/generatedConstants.js';
export { ENVIRONMENTS, TERRAFORM_POP_THRESHOLD };

/** Returns the index of the environment in ENVIRONMENTS. */
export function getEnvIndex(env: string): number {
  return ENVIRONMENTS.indexOf(env as Environment);
}

/** Returns the next better environment, or null if already gaia. */
export function getNextEnvironment(env: string): string | null {
  const idx = getEnvIndex(env);
  if (idx < 0 || idx >= ENVIRONMENTS.length - 1) return null;
  return ENVIRONMENTS[idx + 1];
}

/**
 * Returns the terraform cost for a planet scaled by its size.
 * Base cost increases with each previous terraform, then multiplied
 * by (sizePopulation / TERRAFORM_BASE_POP) so larger planets cost more.
 */
export function getTerraformCost(terraformCount: number, sizePopulation: number): number {
  const baseCost = TERRAFORM_BASE_COST + terraformCount * TERRAFORM_STEP_COST;
  return Math.floor(baseCost * (sizePopulation / TERRAFORM_BASE_POP));
}

/**
 * Returns the worst environment that can be terraformed at the given level.
 */
export function getWorstTerraformableEnv(terraformLevel: number): string {
  if (terraformLevel <= 0) return '';
  if (terraformLevel >= 8) return 'radiated';
  return TERRAFORM_LEVEL_WORST_ENV[terraformLevel] || 'radiated';
}

/**
 * Returns true if the given planet environment can be terraformed with the
 * player's terraform level. A planet is terraformable when:
 *   - terraformLevel > 0
 *   - current environment is at or beyond the level's worst env
 *   - current environment is not already gaia
 */
export function canTerraform(currentEnv: string, terraformLevel: number): boolean {
  if (terraformLevel <= 0) return false;
  if (currentEnv === 'gaia') return false;

  const worstEnv = getWorstTerraformableEnv(terraformLevel);
  if (!worstEnv) return false;

  const currentIdx = getEnvIndex(currentEnv);
  const worstIdx = getEnvIndex(worstEnv);
  // currentEnv must be >= worstEnv (i.e., same index or better = higher index)
  if (currentIdx < worstIdx) return false;

  // Advancing to gaia requires terraform level 8 (Gaia Terraforming tech)
  if (currentEnv === 'terran' && terraformLevel < 8) return false;

  return true;
}

import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import type { PlanetSpecialBonus } from './planetStats.js';
import { applyTurnToPlanet } from './turnSimulation.js';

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

/**
 * Apply terraforming accumulation to a planet's environment.
 * Called with the ECO surplus after pollution cleanup when pop >= 80% max_pop.
 * The final terran→gaia step requires terraform level 8.
 *
 * Returns the updated environment, terraform_progress, and terraform_count,
 * along with whether an advancement occurred.
 */
export function applyTerraforming(
  currentEnv: string,
  currentProgress: number,
  currentCount: number,
  surplusEco: number,
  terraformLevel = 0,
  sizePopulation = TERRAFORM_BASE_POP
): {
  environment: string;
  terraformProgress: number;
  terraformCount: number;
  advanced: boolean;
} {
  let progress = currentProgress + surplusEco;
  let count = currentCount;
  let env = currentEnv;
  let advanced = false;

  while (env !== 'gaia') {
    // Gaia step requires level 8
    if (env === 'terran' && terraformLevel < 8) break;

    const cost = getTerraformCost(count, sizePopulation);
    if (progress < cost) break;

    const next = getNextEnvironment(env);
    if (!next) break;

    progress -= cost;
    count++;
    env = next;
    advanced = true;
  }

  return {
    environment: env,
    terraformProgress: progress,
    terraformCount: count,
    advanced,
  };
}
