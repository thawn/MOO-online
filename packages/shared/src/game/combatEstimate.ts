/**
 * Deterministic combat estimation utilities.
 *
 * Provides fleet strength computation and simulated combat outcomes using a
 * fixed RNG (rng => 0.75) so the AI can plan with reproducible results.
 *
 * These functions are pure — no side effects, no DB access.
 */

import type { Ship, ShipComponent, ShipSpotted } from '../types/ship.js';
import type { Star } from '../types/star.js';
import type { WarState } from '../types/api.js';
import {
  computeShipAttack,
  computeComponentsTroopCapacity,
  designTroopCapacity,
} from '../config/shipComponents.js';
import { resolveGroundCombat } from './groundCombat.js';
import { starDistance } from './shipMovement.js';

/** Fixed RNG seed for deterministic planning. */
const PLANNING_RNG = () => 0.75;

// ─── Fleet Strength ───────────────────────────────────────────────────────

/** Per-weapon damage output of a ship (attack_power × average random = avg * 1.0). */
export function computeShipDps(ship: Ship, componentConfigs: ShipComponent[]): number {
  return computeShipAttack(ship.design?.components ?? [], componentConfigs);
}

/** Total fleet combat strength aggregated from a list of ships. */
export function computeFleetStrength(
  ships: Ship[],
  componentConfigs: ShipComponent[]
): FleetStrength {
  let totalAttack = 0;
  let totalHp = 0;
  let armedCount = 0;

  for (const ship of ships) {
    const attack = computeShipDps(ship, componentConfigs);
    totalAttack += attack;
    totalHp += ship.max_hp ?? 0;
    if (attack > 0) armedCount++;
  }

  return { totalAttack, totalHp, armedShips: armedCount, armedCount };
}

export interface FleetStrength {
  totalAttack: number;
  totalHp: number;
  armedCount: number;
  armedShips: number;
}

/** Compute transport capacity of a fleet of ships. */
export function computeFleetCapacity(
  ships: Ship[],
  componentConfigs: ShipComponent[]
): FleetCapacity {
  let troopPods = 0;
  let colonyPods = 0;
  let transportCount = 0;
  let troopCapacity = 0;

  for (const ship of ships) {
    const comps = ship.design?.components ?? [];
    const troopPodCount = comps.filter((c) => c === 'troop_pod').length;
    const colonyPodCount = comps.filter((c) => c === 'colony_pod').length;

    if (troopPodCount > 0 || colonyPodCount > 0) {
      transportCount++;
    }
    troopPods += troopPodCount;
    colonyPods += colonyPodCount;
    const capacity = ship.design
      ? designTroopCapacity(ship.design, componentConfigs)
      : computeComponentsTroopCapacity(comps, componentConfigs);
    if (capacity > 0) {
      const loaded = ship.troops ?? capacity;
      troopCapacity += Math.max(0, Math.min(capacity, loaded));
    }
  }

  return { troopPods, colonyPods, transportCount, troopCapacity };
}

export interface FleetCapacity {
  troopPods: number;
  colonyPods: number;
  transportCount: number;
  /** Total troops carried, using configured component effects. */
  troopCapacity: number;
}

// ─── Invasion Estimation ──────────────────────────────────────────────────

export interface InvasionEstimate {
  viable: boolean;
  attackerWon: boolean;
  attackerSurvivors: number;
  defenderSurvivors: number;
  rounds: number;
  requiresReinforcements: boolean;
}

/**
 * Estimate invasion feasibility for an attacking planet.
 * Uses shared resolveGroundCombat with deterministic RNG.
 */
export function estimateInvasionFeasibility(
  attackerTroops: number,
  attackerTroopAttack: number,
  defenderTroops: number,
  defenderTroopAttack: number,
  planetDefense: number
): InvasionEstimate {
  const result = resolveGroundCombat(
    attackerTroops,
    attackerTroopAttack,
    defenderTroops,
    defenderTroopAttack,
    planetDefense,
    PLANNING_RNG
  );

  const requiresReinforcements =
    !result.attackerWon && attackerTroops / Math.max(defenderTroops, 1) < 0.5;

  return {
    viable: result.attackerWon,
    attackerWon: result.attackerWon,
    attackerSurvivors: result.attackerSurvivors,
    defenderSurvivors: result.defenderSurvivors,
    rounds: result.rounds.length,
    requiresReinforcements,
  };
}

// ─── Threat Estimation ────────────────────────────────────────────────────

export interface ThreatEstimateInput {
  warState: WarState;
  detectedEnemyShips: Ship[];
  spottedEnemyShips: ShipSpotted[];
  /** Optional owned star IDs for proximity-weighted threat calculation. */
  ownedStarIds?: Set<number>;
  /** Optional star lookup used with ownedStarIds for proximity weighting. */
  starsById?: Map<number, Star>;
  /** Number of own ships, used to normalize proximity threat. */
  ownShipCount?: number;
  /** Distance at which enemy ship proximity threat reaches zero. Defaults to 20 map units. */
  proximityRange?: number;
}

function shipHasWeapon(ship: Ship): boolean {
  const design = ship.design as { components: string[] } | undefined;
  return design?.components.some((c) => c.includes('weapon')) ?? false;
}

/**
 * Compute a normalized threat level (0-1) from diplomatic state and detected
 * enemy ships. War is max threat, alert is half, and peacetime threat scales
 * with enemy ship count, armed enemies, and optional proximity to owned stars.
 */
export function computeThreatLevel(input: ThreatEstimateInput): number {
  if (input.warState === 'war') return 1.0;
  if (input.warState === 'alert') return 0.5;

  const { detectedEnemyShips, spottedEnemyShips } = input;
  const enemyCount = detectedEnemyShips.length + spottedEnemyShips.length;

  let level = 0;
  if (enemyCount > 0) {
    level = Math.min(1, enemyCount / 5);
    if (detectedEnemyShips.some(shipHasWeapon)) {
      level = Math.min(1, level * 1.5);
    }
  }

  if (input.ownedStarIds && input.starsById && input.ownedStarIds.size > 0) {
    const proximityRange = input.proximityRange ?? 20;
    let threatWeight = 0;

    for (const ship of detectedEnemyShips) {
      if (ship.location_type !== 'star') continue;
      const shipStar = input.starsById.get(ship.location_id);
      if (!shipStar) continue;

      let closestDist = Infinity;
      for (const ownedId of input.ownedStarIds) {
        const ownedStar = input.starsById.get(ownedId);
        if (!ownedStar) continue;
        closestDist = Math.min(closestDist, starDistance(ownedStar, shipStar));
      }
      if (closestDist < Infinity) {
        threatWeight += Math.max(0, 1 - closestDist / proximityRange);
      }
    }

    const proximityThreat = Math.min(1, threatWeight / Math.max(1, input.ownShipCount ?? 1));
    level = Math.max(level, proximityThreat);
  }

  return level;
}
