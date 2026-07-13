/**
 * Deterministic combat estimation utilities.
 *
 * Provides fleet strength computation and simulated combat outcomes using a
 * fixed RNG (rng => 0.75) so the AI can plan with reproducible results.
 *
 * These functions are pure — no side effects, no DB access.
 */

import type { Ship, ShipComponent, BattleResult } from '../types/ship.js';
import type { Player } from '../types/player.js';
import { computeShipAttack } from '../config/shipComponents.js';
import { computePlanetTroops, resolveGroundCombat, computeFleetTroops } from './groundCombat.js';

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
  componentConfigs: ShipComponent[],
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

/** Compute troop capacity of a fleet of transport ships. */
export function computeFleetCapacity(
  ships: Ship[],
  componentConfigs: ShipComponent[],
): FleetCapacity {
  let troopPods = 0;
  let colonyPods = 0;
  let transportCount = 0;

  for (const ship of ships) {
    const comps = ship.design?.components ?? [];
    const troopPodCount = comps.filter((c) => c === 'troop_pod').length;
    const colonyPodCount = comps.filter((c) => c === 'colony_pod').length;

    if (troopPodCount > 0 || colonyPodCount > 0) {
      transportCount++;
    }
    troopPods += troopPodCount;
    colonyPods += colonyPodCount;
  }

  return { troopPods, colonyPods, transportCount };
}

export interface FleetCapacity {
  troopPods: number;
  colonyPods: number;
  transportCount: number;
}

// ─── Simulated Combat ─────────────────────────────────────────────────────

export interface SimulatedOutcome {
  attackerWon: boolean;
  attackerSurvivors: Ship[];
  defenderSurvivors: Ship[];
  rounds: CombatRoundSim[];
  expectedAttackerLoss: number;
  expectedDefenderLoss: number;
}

export interface CombatRoundSim {
  round: number;
  attackerDamageDealt: number;
  defenderDamageDealt: number;
}

/**
 * Simulate space combat deterministically with rng => 0.75.
 * Uses the standard combat loop model from shipCombat.ts.
 */
export function deterministicSpaceCombat(
  attackers: Ship[],
  defenders: Ship[],
  componentConfigs: ShipComponent[],
  maxRounds: number = 20,
): SimulatedOutcome {
  let atk = attackers.map((s) => ({ ...s, hp: s.hp }));
  let defn = defenders.map((s) => ({ ...s, hp: s.hp }));

  const rounds: CombatRoundSim[] = [];

  for (let round = 0; round < maxRounds; round++) {
    const retreatingAtk = atk.filter((s) => s.is_retreating);
    const retreatingDef = defn.filter((s) => s.is_retreating);
    atk = atk.filter((s) => !s.is_retreating);
    defn = defn.filter((s) => !s.is_retreating);

    if (atk.length === 0 || defn.length === 0) break;

    const atkPower = atk.reduce((sum, s) => {
      return sum + computeShipDps(s, componentConfigs) * (0.5 + PLANNING_RNG());
    }, 0);

    const defPower = defn.reduce((sum, s) => {
      return sum + computeShipDps(s, componentConfigs) * (0.5 + PLANNING_RNG());
    }, 0);

    const dmgPerAtk = atkPower / (atk.length > 0 ? atk.length : 1);
    const dmgPerDef = defPower / (defn.length > 0 ? defn.length : 1);

    atk = atk.map((s) => ({ ...s, hp: Math.max(0, s.hp - Math.floor(dmgPerDef)) }));
    defn = defn.map((s) => ({ ...s, hp: Math.max(0, s.hp - Math.floor(dmgPerAtk)) }));

    const atkDestroyed = atk.filter((s) => s.hp <= 0);
    const defDestroyed = defn.filter((s) => s.hp <= 0);
    atk = atk.filter((s) => s.hp > 0);
    defn = defn.filter((s) => s.hp > 0);

    rounds.push({
      round: round + 1,
      attackerDamageDealt: Math.floor(atkPower),
      defenderDamageDealt: Math.floor(defPower),
    });
  }

  const survivors = {
    attackerSurvivors: [...atk, ...attackers.filter((s) => s.is_retreating && s.hp > 0)],
    defenderSurvivors: [...defn, ...defenders.filter((s) => s.is_retreating && s.hp > 0)],
  };

  return {
    attackerWon: defn.length === 0 && defenders.every((s) => s.is_retreating),
    ...survivors,
    rounds,
    expectedAttackerLoss: attackers.length - survivors.attackerSurvivors.length,
    expectedDefenderLoss: defenders.length - survivors.defenderSurvivors.length,
  };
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
  planetDefense: number,
): InvasionEstimate {
  const result = resolveGroundCombat(
    attackerTroops,
    attackerTroopAttack,
    defenderTroops,
    defenderTroopAttack,
    planetDefense,
    PLANNING_RNG,
  );

  const requiresReinforcements = !result.attackerWon && attackerTroops / Math.max(defenderTroops, 1) < 0.5;

  return {
    viable: result.attackerWon,
    attackerWon: result.attackerWon,
    attackerSurvivors: result.attackerSurvivors,
    defenderSurvivors: result.defenderSurvivors,
    rounds: result.rounds.length,
    requiresReinforcements,
  };
}

// ─── Convenience: Estimate required troops ────────────────────────────────

export interface TroopEstimate {
  currentTroops: number;
  estimatedResult: InvasionEstimate;
  troopsNeeded: number;
  isRisky: boolean;
}

/**
 * Estimate how many attacking troops are needed to capture a planet.
 * Returns the current estimate plus whether reinforcement is needed.
 */
export function estimateRequiredTroops(
  attackerTroops: number,
  attackerPlayer: Player,
  defenderPlayer: Player,
  defenderPlanet: { population: number; defense: number },
  troopFactorMultiplier: number = 1.0,
): TroopEstimate {
  const defenderTroops = defenderPlanet.population * defenderPlayer.troop_factor * troopFactorMultiplier;
  const estimate = estimateInvasionFeasibility(
    attackerTroops,
    attackerPlayer.troop_attack,
    defenderTroops,
    defenderPlayer.troop_attack,
    defenderPlanet.defense,
  );

  // Estimate troops needed: attacker needs about 3.5x defender effective strength
  // (accounting for defense boost and home-field advantage)
  const defenseMultiplier = 3;
  const defenseBoostTroops = Math.min(defenderTroops, defenderPlanet.defense);
  const unboostedTroops = defenderTroops - defenseBoostTroops;
  const effectiveDefenderStrength = (defenseBoostTroops * defenseMultiplier * defenderPlayer.troop_attack * 1.25) + (unboostedTroops * defenderPlayer.troop_attack * 1.25);
  const troopsNeeded = Math.ceil(effectiveDefenderStrength * 2.8 / (attackerPlayer.troop_attack * 1.0));

  const isRisky = estimate.viable && estimate.attackerSurvivors < defenderTroops * 0.3;

  return {
    currentTroops: attackerTroops,
    estimatedResult: estimate,
    troopsNeeded: Math.max(troopsNeeded, defenderTroops + 1),
    isRisky,
  };
}

// ─── Diplomatic State Computation ──────────────────────────────────────────

/**
 * Diplomatic state computed from battle results.
 * `war` = actively fighting, `alert` = significant losses, `peace` = calm.
 */
export type DiplomaticState = 'peace' | 'alert' | 'war';

/**
 * Compute diplomatic state based on battle results from the previous turn.
 * Uses sigmoid probability based on PP loss vs threshold.
 *
 * 1000 PP default for 50% chance in 20% spread means:
 * - At threshold (1000): 50% chance
 * - Sigmoid slope centered at threshold with scale 200
 */
export function computeDiplomaticState(
  battleResults: BattleResult[],
  playerWarThreshold: number,
  aggressionFactor: number,
  planetsLostThisTurn: number,
): DiplomaticState {
  // Planet lost = instant war (100%)
  if (planetsLostThisTurn > 0) {
    return 'war';
  }

  // Sum PP lost (ship HP destroyed) from this player's battles
  let ppLost = 0;
  for (const battle of battleResults) {
    if (battle.attackerOwnerId === 0 || battle.defenderOwnerId === 0) continue;

    // This player was on either side — sum destroyed ship HP
    for (const round of (battle as any).rounds || []) {
      if (round.attackerShipsDestroyed) {
        for (const destroyed of round.attackerShipsDestroyed) {
          // We don't have HP info in battle results, so use a simplified estimate
          // Each destroyed ship costs ~100 PP average
          ppLost += 100;
        }
      }
      if (round.defenderShipsDestroyed) {
        for (const destroyed of round.defenderShipsDestroyed) {
          ppLost += 100;
        }
      }
    }

    // Also count surrendered ships as losses
    if (battle.surrenderedShips) {
      for (const surrendered of battle.surrenderedShips) {
        ppLost += 100;
      }
    }
  }

  if (ppLost <= 0) {
    return 'peace';
  }

  const effectiveThreshold = playerWarThreshold / aggressionFactor;

  // Sigmoid probability: P(war) = 1 / (1 + exp(-(ppLost - threshold) / scale))
  // scale = 200 provides ~20% spread around threshold
  const scale = 200;
  const probability = 1 / (1 + Math.exp(-(ppLost - effectiveThreshold) / scale));

  if (probability >= 0.5) {
    return 'war';
  } else if (probability >= 0.25) {
    return 'alert';
  }

  return 'peace';
}
