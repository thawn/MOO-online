import { isEnvironmentColonizable } from '@mooo/shared';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';
import type { AiGameState } from './types.js';

/** Score a planet for colonization. Higher = more desirable. */
export function scoreColonizePlanet(
  planet: {
    id: number;
    star_id: number;
    max_pop: number;
    environment: string;
    special: string;
    owner_id: number | null;
  },
  player: AiGameState['player'],
  config: AiConfig = DEFAULT_AI_CONFIG
): number {
  if (planet.owner_id !== null) return -Infinity;
  if (!isEnvironmentColonizable(planet.environment, player)) return -Infinity;

  let score = 0;
  score += planet.max_pop * config.expansion.colonizePopWeight;

  if (planet.environment === player.optimal_env) {
    score += config.expansion.optimalEnvBonus;
  }

  const specials = planet.special
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (specials.length > 1) {
    score += specials.length * config.expansion.specialBonus;
  }

  return score;
}

/** Check if a design already exists by name */
export function designExists(state: AiGameState, name: string): boolean {
  return state.shipDesigns.some((d) => d.name === name);
}
