import { isEnvironmentColonizable } from '@mooo/shared';
import type { AiGameState } from '../types.js';
import { assessInvasionFeasibility } from '../combatEstimate.js';
import { hasMilitaryAdvantageOver } from '../scoring.js';
import { isTreatyBlockingAttack } from '../treaties.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from '../config.js';

/**
 * Score a planet for colonization. Higher = more desirable.
 * Returns -Infinity for non-colonizable environments.
 */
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

  // Prefer optimal environment
  if (planet.environment === player.optimal_env) {
    score += config.expansion.optimalEnvBonus;
  }

  // Bonus for specials
  const specials = planet.special
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (specials.length > 1) {
    score += specials.length * config.expansion.specialBonus;
  }

  return score;
}

/** Gather all scored colonizable targets across explored planets */
export function getColonizableTargets(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): Array<{ planetId: number; starId: number; score: number }> {
  const targets: Array<{ planetId: number; starId: number; score: number }> = [];

  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    const s = scoreColonizePlanet(planet, state.player, config);
    if (s > -Infinity && s > 0) {
      targets.push({ planetId: planet.id, starId: planet.star_id, score: s });
    }
  }

  targets.sort((a, b) => b.score - a.score);
  return targets;
}

/** Score a planet for invasion. Higher = more desirable target. */
export function scoreInvadePlanet(
  planet: {
    id: number;
    star_id: number;
    max_pop: number;
    population: number;
    owner_id: number | null;
    defense: number;
  },
  player: AiGameState['player'],
  state?: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): number {
  if (planet.owner_id === null || planet.owner_id === player.id) return -Infinity;

  let score = 0;
  score += planet.max_pop * config.expansion.invadePopWeight;
  score += planet.population * config.expansion.invadePopulationWeight;
  score -= (planet.defense ?? 0) * config.expansion.invadeDefensePenalty;

  if (state && state.warState === 'war') {
    score *= config.expansion.warInvasionMultiplier;
  }

  return score * config.military.aggression;
}

/** Gather all scored enemy-owned invasion targets */
export function getInvasionTargets(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): Array<{ planetId: number; starId: number; score: number }> {
  const targets: Array<{ planetId: number; starId: number; score: number }> = [];
  const seenPlanets = new Set<number>();

  const processPlanet = (planet: {
    id: number;
    star_id: number;
    max_pop: number;
    population: number;
    owner_id: number | null;
    defense: number;
  }) => {
    if (planet.owner_id === null || planet.owner_id === state.player.id) return;
    if (seenPlanets.has(planet.id)) return;
    seenPlanets.add(planet.id);

    const s = scoreInvadePlanet(planet, state.player, state, config);
    if (s === -Infinity) return;

    const ownerId = planet.owner_id;
    if (ownerId === null) return;
    if (isTreatyBlockingAttack(state, ownerId, config)) return;
    const weaker = hasMilitaryAdvantageOver(state, ownerId, config.military.offensiveMilitaryRatio);

    // Use actual combat feasibility — block suicidal invasions against peers,
    // but when the opponent is visibly weaker overall the AI can bring its
    // superior fleet to clear the system first.
    const assessment = assessInvasionFeasibility(state, planet.id);
    if (assessment.isSuicidal && !weaker) return;

    let adjustedScore = s + assessment.attackerSurvivors * 10;
    if (!assessment.viable) {
      adjustedScore -= 200 * config.military.invasionRiskAversion;
    }
    if (weaker) {
      adjustedScore += config.military.weakerOpponentBonus;
    }

    targets.push({ planetId: planet.id, starId: planet.star_id, score: adjustedScore });
  };

  for (const [, planet] of Object.entries(state.planets)) {
    processPlanet(planet);
  }

  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    processPlanet(planet);
  }

  targets.sort((a, b) => b.score - a.score);
  return targets;
}

/**
 * Get all colonizable planets in a given star system.
 */
export function getColonizablePlanetsAtStar(
  state: AiGameState,
  starId: number
): Array<{ id: number; max_pop: number }> {
  const result: Array<{ id: number; max_pop: number }> = [];

  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    if (planet.star_id === starId && planet.owner_id === null) {
      if (isEnvironmentColonizable(planet.environment, state.player)) {
        result.push({ id: planet.id, max_pop: planet.max_pop });
      }
    }
  }
  return result;
}
