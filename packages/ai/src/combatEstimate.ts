/**
 * AI-specific combat estimation helpers.
 *
 * Wraps shared combatEstimate functions with full game state context to
 * assess invasion viability and suicide risk.
 */

import type { AiGameState } from './types.js';
import type { Player } from '@mooo/shared';
import {
  computeFleetCapacity,
  computeFleetTroops,
  computeThreatLevel as computeSharedThreatLevel,
  estimateInvasionFeasibility,
  projectPlanetDefenseAfterTurn,
  DEFAULT_TROOP_ATTACK,
} from '@mooo/shared';
import { findPlanetById, getEnemyArmedShipsAtStar } from './scoring.js';

// ─── Fleet Strength Assessment ────────────────────────────────────────────

/**
 * Assess the combat situation at a star system.
 * Returns viability, threat level, and suicide risk.
 */
// ─── Invasion Feasibility ─────────────────────────────────────────────────

export interface InvasionAssessment {
  viable: boolean;
  attackerWon: boolean;
  attackerSurvivors: number;
  defenderSurvivors: number;
  rounds: number;
  requiresReinforcements: boolean;
  aiTroopPodsAtStar: number;
  aiTroopsAtStar: number;
  requiresArmedEscort: boolean;
  isSuicidal: boolean;
}

/**
 * Determine if invasion is viable without suicidal waste.
 */
export function assessInvasionFeasibility(
  state: AiGameState,
  planetId: number
): InvasionAssessment {
  const planet = findPlanetById(state, planetId);
  if (!planet) {
    return {
      viable: false,
      attackerWon: false,
      attackerSurvivors: 0,
      defenderSurvivors: 0,
      rounds: 0,
      requiresReinforcements: false,
      aiTroopPodsAtStar: 0,
      aiTroopsAtStar: 0,
      requiresArmedEscort: false,
      isSuicidal: false,
    };
  }

  const starId = planet.star_id;

  const aiShipsAtStar = state.ships.filter(
    (s) =>
      (s.location_type === 'star' && s.location_id === starId) ||
      (s.location_type === 'planet' && findPlanetById(state, s.location_id)?.star_id === starId)
  );

  const aiTroopPods = computeFleetCapacity(aiShipsAtStar, state.shipComponents).troopPods;
  const aiTroopsAtStar = computeFleetTroops(aiShipsAtStar, state.shipComponents);

  // Enemy armed ships at this star
  const enemyArmed = getEnemyArmedShipsAtStar(state, starId);
  const aiArmed = aiShipsAtStar.some((s) => {
    const design = s.design as { components: string[] } | undefined;
    return design?.components.some((c) => c.includes('weapon'));
  });

  const isSuicidal = !aiArmed && enemyArmed.length > 0;
  const requiresArmedEscort = enemyArmed.length > 0;

  // Enemy planet troops
  const defenderOwnerId = planet.owner_id;
  if (defenderOwnerId == null) {
    const viable = !!aiArmed && !isSuicidal;
    return {
      viable,
      attackerWon: viable,
      attackerSurvivors: viable ? aiTroopsAtStar : 0,
      defenderSurvivors: 0,
      rounds: 0,
      requiresReinforcements: false,
      aiTroopPodsAtStar: aiTroopPods,
      aiTroopsAtStar,
      requiresArmedEscort,
      isSuicidal,
    };
  }

  let defenderPlayer: Player | undefined;
  let defenderTechBonuses: Record<string, number> | undefined;
  let defenderTroopAttack = DEFAULT_TROOP_ATTACK;

  if (defenderOwnerId === state.player.id) {
    defenderPlayer = state.player;
    defenderTroopAttack = state.player.troop_attack;
  } else {
    const defender = state.opponents[String(defenderOwnerId)];
    if (defender) {
      defenderPlayer = defender;
      defenderTechBonuses = defender.techBonuses;
      defenderTroopAttack = defender.troop_attack * (defender.techBonuses?.['troop_attack'] ?? 1);
    }
  }

  let effectiveTroops = planet.troops ?? 0;
  let planetDefense = planet.defense ?? 0;

  if (defenderPlayer) {
    const star = state.stars.find((s) => s.id === planet.star_id) ?? null;
    const projected = projectPlanetDefenseAfterTurn(
      planet,
      defenderPlayer,
      state.planetSpecials ?? [],
      defenderTechBonuses,
      star
    );
    effectiveTroops = projected.troops;
    planetDefense = projected.defense;
  }

  const estimate = estimateInvasionFeasibility(
    aiTroopsAtStar,
    state.player.troop_attack,
    effectiveTroops,
    defenderTroopAttack,
    planetDefense
  );

  return {
    viable: estimate.viable && !isSuicidal,
    attackerWon: estimate.attackerWon,
    attackerSurvivors: estimate.attackerSurvivors,
    defenderSurvivors: estimate.defenderSurvivors,
    rounds: estimate.rounds,
    requiresReinforcements: estimate.requiresReinforcements,
    aiTroopPodsAtStar: aiTroopPods,
    aiTroopsAtStar,
    requiresArmedEscort,
    isSuicidal,
  };
}

// ─── Threat Level ─────────────────────────────────────────────────────────

export function computeThreatLevel(state: AiGameState): number {
  return computeSharedThreatLevel({
    warState: state.warState,
    detectedEnemyShips: state.detectedEnemyShips,
    spottedEnemyShips: state.spottedEnemyShips,
  });
}
