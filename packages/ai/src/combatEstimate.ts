/**
 * AI-specific combat estimation helpers.
 *
 * Wraps shared combatEstimate functions with full game state context to
 * assess invasion viability, fleet strength at stars, and suicide risk.
 */

import type { Ship, ShipComponent, BattleResult, PlanetWithStats, Player, PlayerPublic } from '@mooo/shared';
import type { AiGameState } from './types.js';
import {
  computeFleetStrength,
  computeFleetCapacity,
  estimateInvasionFeasibility,
  computeDiplomaticState,
} from '@mooo/shared';
import { findPlanetById, getEnemyArmedShipsAtStar } from './scoring.js';

// Re-export from shared for backwards compatibility
export { computeDiplomaticState };

/** @deprecated Use computeDiplomaticState instead. */
export function computeWarState(
  battleResults: BattleResult[],
  playerWarThreshold: number,
  aggressionFactor: number,
  planetsLostThisTurn: number,
): import('@mooo/shared').DiplomaticState {
  return computeDiplomaticState(battleResults, playerWarThreshold, aggressionFactor, planetsLostThisTurn);
}

// ─── Fleet Strength Assessment ────────────────────────────────────────────

export interface FleetAssessment {
  aiFleetStrength: ReturnType<typeof computeFleetStrength>;
  enemyFleetStrength: ReturnType<typeof computeFleetStrength>;
  aiIsArmed: boolean;
  enemyIsArmed: boolean;
  isSuicidal: boolean;
  recommendedAction: 'retreat' | 'engage' | 'avoid';
}

/**
 * Assess the combat situation at a star system.
 * Returns viability, threat level, and suicide risk.
 */
export function assessStarSystemCombat(
  state: AiGameState,
  starId: number,
): FleetAssessment {
  const aiShipsAtStar = state.ships.filter(
    (s) => (s.location_type === 'star' && s.location_id === starId) ||
           (s.location_type === 'planet' && findPlanetById(state, s.location_id)?.star_id === starId),
  );

  const enemyShipsAtStar = state.detectedEnemyShips.filter(
    (s) => (s.location_type === 'star' && s.location_id === starId) ||
           (s.location_type === 'planet' && findPlanetById(state, s.location_id)?.star_id === starId),
  );

  const aiStrength = computeFleetStrength(aiShipsAtStar, state.shipComponents);
  const enemyStrength = computeFleetStrength(enemyShipsAtStar, state.shipComponents);

  const aiIsArmed = aiStrength.armedCount > 0;
  const enemyIsArmed = enemyStrength.armedCount > 0;

  // Suicidal: enemy armed with more attack power than AI
  const isSuicidal = enemyIsArmed && (!aiIsArmed || enemyStrength.totalAttack > aiStrength.totalAttack * 1.5);

  let recommendedAction: 'retreat' | 'engage' | 'avoid' = 'engage';
  if (isSuicidal) {
    recommendedAction = 'avoid';
  } else if (aiIsArmed && enemyIsArmed && (aiStrength.totalAttack < enemyStrength.totalAttack * 0.4)) {
    recommendedAction = 'retreat';
  }

  return {
    aiFleetStrength: aiStrength,
    enemyFleetStrength: enemyStrength,
    aiIsArmed,
    enemyIsArmed,
    isSuicidal,
    recommendedAction,
  };
}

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
  planetId: number,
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

  // Count ships at this star
  const aiShipsAtStar = state.ships.filter(
    (s) => (s.location_type === 'star' && s.location_id === starId) ||
           (s.location_type === 'planet' && findPlanetById(state, s.location_id)?.star_id === starId),
  );

  // Count troop transport ships
  const transportShips = aiShipsAtStar.filter((s) => {
    const design = s.design as { components: string[] } | undefined;
    return design?.components.includes('troop_pod');
  });

  const aiTroopPods = computeFleetCapacity(transportShips, state.shipComponents).troopPods;

  // Compute actual troop count from transport designs
  const troopShipDesigns = aiShipsAtStar.filter((s) => {
    const design = s.design as { components: string[] } | undefined;
    return design?.components.includes('troop_pod');
  });

  const aiTroopsAtStar = troopShipDesigns.reduce((sum, s) => {
    const comps = s.design?.components ?? [];
    const podCount = comps.filter((c) => c === 'troop_pod').length;
    return sum + podCount;
  }, 0);

  // Enemy armed ships at this star
  const enemyArmed = getEnemyArmedShipsAtStar(state, starId);
  const aiArmed = aiShipsAtStar.some((s) => {
    const design = s.design as { components: string[] } | undefined;
    return design?.components.some((c) => c.includes('weapon'));
  });

  const isSuicidal = !aiArmed && enemyArmed.length > 0;

  // Enemy planet troops
  const defenderOwnerId = planet.owner_id;
  if (defenderOwnerId == null) {
    return {
      viable: !!aiArmed,
      attackerWon: aiArmed,
      attackerSurvivors: aiTroopsAtStar,
      defenderSurvivors: 0,
      rounds: 0,
      requiresReinforcements: false,
      aiTroopPodsAtStar: aiTroopPods,
      aiTroopsAtStar,
      requiresArmedEscort: !!aiArmed,
      isSuicidal,
    };
  }

  // PlayerPublic only has id, name, color, species - can't access troop_factor
  // Use a default calculation when defender is only public info
  let effectiveTroops: number;
  let defenderTroopAttack: number;

  if (state.opponents[String(defenderOwnerId)]) {
    const defender = state.opponents[String(defenderOwnerId)] as PlayerPublic & { troop_factor?: number; troop_attack?: number };
    effectiveTroops = Math.ceil(planet.population * (defender.troop_factor ?? 0.5));
    defenderTroopAttack = defender.troop_attack ?? 1.0;
  } else {
    effectiveTroops = Math.ceil(planet.population * state.player.troop_factor);
    defenderTroopAttack = state.player.troop_attack;
  }

  const planetDefense = planet.defense ?? 0;

  const estimate = estimateInvasionFeasibility(
    aiTroopsAtStar,
    state.player.troop_attack,
    effectiveTroops,
    defenderTroopAttack,
    planetDefense,
  );

  const requiresArmedEscort = aiArmed || enemyArmed.length > 0;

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
  let level = 0;

  // War state = max threat
  if (state.warState === 'war') return 1.0;
  if (state.warState === 'alert') return 0.5;

  // Count detected enemy ships
  const enemyCount = state.detectedEnemyShips.length + state.spottedEnemyShips.length;
  if (enemyCount > 0) {
    // Base threat from enemy ships
    level = Math.min(1, enemyCount / 5);

    // Boost if enemy has armed ships
    const enemyArmed = state.detectedEnemyShips.some((s) => {
      const design = s.design as { components: string[] } | undefined;
      return design?.components.some((c) => c.includes('weapon'));
    });
    if (enemyArmed) {
      level = Math.min(1, level * 1.5);
    }
  }

  return level;
}

export function hasThreat(state: AiGameState): boolean {
  return state.warState === 'war' || state.warState === 'alert';
}

export function isAtWar(state: AiGameState): boolean {
  return state.warState === 'war';
}
