/**
 * Deterministic combat estimation utilities.
 *
 * Provides fleet strength computation and simulated combat outcomes using a
 * fixed RNG (rng => 0.75) so the AI can plan with reproducible results.
 *
 * These functions are pure — no side effects, no DB access.
 */

import type { Ship, ShipComponent, ShipHullSize, ShipSpotted } from '../types/ship.js';
import type { Star } from '../types/star.js';
import type { WarState } from '../types/api.js';
import {
  computeShipAttack,
  computeShipHP,
  computeComponentsTroopCapacity,
  designTroopCapacity,
  shipIsArmed,
} from '../config/shipComponents.js';
import { resolveGroundCombat } from './groundCombat.js';
import { resolveLocationCombatWithDefense } from './planetaryDefense.js';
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
  /** Component configs for capability checks; falls back to legacy weapon-name matching. */
  componentConfigs?: ShipComponent[];
}

function shipHasWeapon(ship: Ship, componentConfigs?: ShipComponent[]): boolean {
  return shipIsArmed(ship, componentConfigs);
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
    if (detectedEnemyShips.some((ship) => shipHasWeapon(ship, input.componentConfigs))) {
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

// ─── Ground Assault Requirements ──────────────────────────────────────────

export interface GroundAssaultEstimate {
  viable: boolean;
  /** Minimum attacking troops needed to win under deterministic planning RNG. */
  requiredTroops: number;
  attackerSurvivors: number;
  troopLosses: number;
  rounds: number;
}

/**
 * Find the minimum attacking troops needed for a deterministic ground-combat
 * victory, then return the projected survivors and losses for that force.
 */
export function estimateMinimumInvasionTroops(
  attackerTroopAttack: number,
  defenderTroops: number,
  defenderTroopAttack: number,
  planetDefense: number
): GroundAssaultEstimate {
  const evaluate = (troops: number) =>
    estimateInvasionFeasibility(
      troops,
      attackerTroopAttack,
      defenderTroops,
      defenderTroopAttack,
      planetDefense
    );

  let upper = Math.max(1, defenderTroops * 4 + planetDefense * 4 + 1);
  while (!evaluate(upper).viable && upper < 100000) upper *= 2;
  if (!evaluate(upper).viable) {
    return {
      viable: false,
      requiredTroops: 0,
      attackerSurvivors: 0,
      troopLosses: 0,
      rounds: 0,
    };
  }

  // Deterministic ground combat is not strictly monotonic in attacker count
  // (round-count changes can create small non-viable pockets near the
  // threshold), so find the first winning force with an upward scan instead
  // of binary-searching. Cap the number of probes for very large forces.
  const step = Math.max(0.01, upper / 10000);
  let previous = 0;
  for (let probe = step; probe <= upper + step; probe += step) {
    const troops = Number(probe.toFixed(2));
    if (troops <= 0) continue;
    if (!evaluate(troops).viable) {
      previous = probe;
      continue;
    }

    // Refine the interval where the first win was found to at least 0.01.
    if (step > 0.01) {
      const fineStep = Math.min(0.01, step / 10);
      for (let fine = previous + fineStep; fine <= probe + 1e-9; fine += fineStep) {
        const candidate = Number(fine.toFixed(2));
        if (candidate <= 0) continue;
        const result = evaluate(candidate);
        if (result.viable) {
          return {
            viable: true,
            requiredTroops: candidate,
            attackerSurvivors: result.attackerSurvivors,
            troopLosses: Math.max(0, candidate - result.attackerSurvivors),
            rounds: result.rounds,
          };
        }
      }
    }

    const result = evaluate(troops);
    return {
      viable: true,
      requiredTroops: troops,
      attackerSurvivors: result.attackerSurvivors,
      troopLosses: Math.max(0, troops - result.attackerSurvivors),
      rounds: result.rounds,
    };
  }

  return {
    viable: false,
    requiredTroops: 0,
    attackerSurvivors: 0,
    troopLosses: 0,
    rounds: 0,
  };
}

// ─── Space Battle Losses ──────────────────────────────────────────────────

export interface SpaceBattleEstimateInput {
  attackers: Ship[];
  defenders: Ship[];
  componentConfigs: ShipComponent[];
  hullConfigs: ShipHullSize[];
  planetDefenses?: Array<{
    planetId: number;
    planetName: string;
    ownerId: number;
    defense: number;
  }>;
  starName: string;
  starId: number;
  playerTechNames?: Map<number, string[]>;
  surrenderChances?: Record<number, number>;
  xenoFriendliness?: Record<number, number>;
  rng?: () => number;
}

export interface SpaceBattleEstimate {
  attackerWon: boolean;
  attackerLostShipIds: number[];
  defenderLostShipIds: number[];
  attackerSurvivors: Ship[];
  defenderSurvivors: Ship[];
  defenseRemaining: Record<number, number>;
}

/**
 * Deterministic space-battle estimate including planetary defenses.
 * Returns own/defender ship IDs lost plus whether any defender or orbital
 * defense remains after the battle.
 */
export function estimateSpaceBattleLosses(input: SpaceBattleEstimateInput): SpaceBattleEstimate {
  const planetDefenses = input.planetDefenses ?? [];
  const normalize = (ship: Ship): Ship => {
    const hp =
      Number.isFinite(ship.hp) && ship.hp > 0
        ? ship.hp
        : Number.isFinite(ship.max_hp) && ship.max_hp > 0
          ? ship.max_hp
          : Math.max(
              1,
              ship.design
                ? computeShipHP(
                    ship.design.hull_size,
                    ship.design.components,
                    input.hullConfigs,
                    input.componentConfigs
                  )
                : 1
            );
    const maxHp = Number.isFinite(ship.max_hp) && ship.max_hp > 0 ? ship.max_hp : hp;
    return { ...ship, hp, max_hp: maxHp };
  };
  const normalizedAttackers = input.attackers.map(normalize);
  const normalizedDefenders = input.defenders.map(normalize);
  const ships = [...normalizedAttackers, ...normalizedDefenders];
  const result = resolveLocationCombatWithDefense(
    ships,
    input.componentConfigs,
    input.hullConfigs,
    input.starName,
    input.starId,
    planetDefenses,
    input.surrenderChances ?? {},
    input.xenoFriendliness ?? {},
    input.rng ?? PLANNING_RNG,
    input.playerTechNames ?? new Map(),
    new Set(),
    undefined
  );

  const survivorIds = new Set(result.survivors.map((ship) => ship.id));
  const attackerIds = new Set(normalizedAttackers.map((ship) => ship.id));
  const defenderIds = new Set(normalizedDefenders.map((ship) => ship.id));
  const attackerSurvivors = result.survivors.filter((ship) => attackerIds.has(ship.id));
  const defenderSurvivors = result.survivors.filter((ship) => defenderIds.has(ship.id));
  const attackerLostShipIds = normalizedAttackers
    .filter((ship) => !survivorIds.has(ship.id))
    .map((ship) => ship.id);
  const defenderLostShipIds = normalizedDefenders
    .filter((ship) => !survivorIds.has(ship.id))
    .map((ship) => ship.id);
  const defenseRemaining = Object.fromEntries(
    planetDefenses.map((pd) => [pd.planetId, result.defenseRemaining[pd.planetId] ?? pd.defense])
  );
  const defendersRemain =
    defenderSurvivors.length > 0 || Object.values(defenseRemaining).some((value) => value > 0);

  return {
    attackerWon: !defendersRemain,
    attackerLostShipIds,
    defenderLostShipIds,
    attackerSurvivors,
    defenderSurvivors,
    defenseRemaining,
  };
}
