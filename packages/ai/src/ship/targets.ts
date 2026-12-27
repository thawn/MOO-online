import { isEnvironmentColonizable } from '@mooo/shared';
import type { AiGameState } from '../types.js';
import { evaluateAllAttackCampaigns, type AttackCampaign } from '../attackCampaign.js';
import { scoreColonizePlanet } from '../scoring.js';
import {
  canAttackOpponent,
  isHostileOpponent,
  isOffenseUnlocked,
  isTreatyBlockingAttack,
} from '../treaties.js';
import { getActiveCampaignNeeds } from '../attackCampaignExecution.js';
import { isCampaignAbandonedAgainst } from '../attackCampaignLifecycle.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from '../config.js';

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

/** Profitable campaigns against hostile opponents the AI is allowed to attack. */
export function getApprovedInvasionCampaigns(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): AttackCampaign[] {
  if (!isOffenseUnlocked(state, config)) return [];
  return [...evaluateAllAttackCampaigns(state, config).values()].filter(
    (campaign) =>
      campaign.approved &&
      campaign.targetPlanetIds.length > 0 &&
      !isCampaignAbandonedAgainst(state, campaign.opponentId) &&
      canAttackOpponent(state, campaign.opponentId, config)
  );
}

/** Gather all cost-beneficial enemy-owned invasion targets */
export function getInvasionTargets(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): Array<{ planetId: number; starId: number; score: number }> {
  const targets: Array<{ planetId: number; starId: number; score: number }> = [];
  const activeCampaigns = getActiveCampaignNeeds(state);
  if (activeCampaigns.length > 0) {
    for (const active of activeCampaigns) {
      if (
        !isHostileOpponent(state, active.campaign.opponentId) ||
        isTreatyBlockingAttack(state, active.campaign.opponentId, config)
      ) {
        continue;
      }
      for (const need of active.needs) {
        targets.push({
          planetId: need.planet.id,
          starId: need.starId,
          score: scoreInvadePlanet(need.planet, state.player, state, config),
        });
      }
    }
    return targets;
  }

  for (const campaign of getApprovedInvasionCampaigns(state, config)) {
    for (const planet of campaign.planets) {
      targets.push({
        planetId: planet.planetId,
        starId: planet.starId,
        score: planet.gain - planet.troopCostStanding,
      });
    }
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

export { scoreColonizePlanet } from '../scoring.js';
