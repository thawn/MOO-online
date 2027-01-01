import type { Ship, ShipComponent } from '../types/ship.js';
import { designTroopCapacity } from '../config/shipComponents.js';
import {
  DEFAULT_TROOP_ATTACK,
  DEFAULT_TROOP_FACTOR,
  GROUND_COMBAT_DEFENDER_ADVANTAGE,
  GROUND_COMBAT_DEFENSE_MULTIPLIER,
  GROUND_COMBAT_MAX_ROUNDS,
  GROUND_COMBAT_ROLL_MIN,
  GROUND_COMBAT_ROLL_RANGE,
} from '../config/generatedConstants.js';

/** Shared fallback troop stats matching schema defaults when a player record is unavailable. */
export { DEFAULT_TROOP_ATTACK, DEFAULT_TROOP_FACTOR };

/** Troop capacity of a single ship design (0 when design is missing). */
export function shipTroopCapacity(ship: Ship, componentConfigs: ShipComponent[]): number {
  if (!ship.design) return 0;
  return designTroopCapacity(ship.design, componentConfigs);
}

/**
 * Troops currently loaded on a ship.
 * `ship.troops === 0` means empty; null/undefined means full design capacity.
 */
export function shipLoadedTroops(ship: Ship, componentConfigs: ShipComponent[]): number {
  const capacity = shipTroopCapacity(ship, componentConfigs);
  if (capacity <= 0) return 0;
  const loaded = ship.troops ?? capacity;
  return Math.max(0, Math.min(capacity, loaded));
}

/**
 * Compute total troops carried by a fleet of ships.
 * Uses each ship's loaded troop count, falling back to design capacity.
 */
export function computeFleetTroops(ships: Ship[], componentConfigs: ShipComponent[]): number {
  return ships.reduce((sum, ship) => sum + shipLoadedTroops(ship, componentConfigs), 0);
}

export interface GroundCombatRound {
  round: number;
  attackerDamageDealt: number;
  defenderDamageDealt: number;
}

export interface GroundCombatResult {
  attackerWon: boolean;
  attackerSurvivors: number;
  defenderSurvivors: number;
  rounds: GroundCombatRound[];
}

/**
 * Resolve ground combat between attacking troops and defending troops.
 *
 * Combat model:
 * - Defender gets a 1.25x home-field advantage on combat power
 * - Planet defense installations boost defending troops: each unit of defense
 *   triples the attack and HP of one unit of defending troops (up to min(troops, defense))
 *   Boosted troops deal 3x damage and take 1/3 the damage
 *   Defense installations are NOT consumed/degraded in ground combat
 * - Each round, each side rolls: troops * attack_power * random(0.5, 1.5)
 * - Damage reduces opposing troops until one side is eliminated
 * - Max 15 rounds to prevent infinite loops
 */
export function resolveGroundCombat(
  attackerTroops: number,
  attackerTroopAttack: number,
  defenderTroops: number,
  defenderTroopAttack: number,
  planetDefense: number,
  rng: () => number = Math.random
): GroundCombatResult {
  const rounds: GroundCombatRound[] = [];
  const defenderAdvantage = GROUND_COMBAT_DEFENDER_ADVANTAGE;

  let atk = attackerTroops;
  let def = defenderTroops;

  if (atk <= 0) {
    return { attackerWon: false, attackerSurvivors: 0, defenderSurvivors: def, rounds };
  }
  if (def <= 0) {
    return { attackerWon: true, attackerSurvivors: atk, defenderSurvivors: 0, rounds };
  }

  for (let round = 1; round <= GROUND_COMBAT_MAX_ROUNDS; round++) {
    if (atk <= 0 || def <= 0) break;
    const roll = () => GROUND_COMBAT_ROLL_MIN + rng() * GROUND_COMBAT_ROLL_RANGE;

    // Attacker combat power
    const atkPower = atk * attackerTroopAttack * roll();

    // Defense boost: each unit of defense triples 1 unit of defender troops'
    // attack and HP (survivability). Split troops into boosted and unboosted pools.
    const boostedTroops = Math.min(def, planetDefense);
    const unboostedTroops = def - boostedTroops;
    const defenseMultiplier = GROUND_COMBAT_DEFENSE_MULTIPLIER;
    const boostedPower =
      boostedTroops * defenderTroopAttack * defenseMultiplier * roll() * defenderAdvantage;
    const unboostedPower = unboostedTroops * defenderTroopAttack * roll() * defenderAdvantage;
    const totalDefPower = boostedPower + unboostedPower;

    // Compute raw defender loss based on attacker power
    const defLossRaw = Math.min(def, atkPower / Math.max(totalDefPower, 1));

    // Split loss between boosted and unboosted: boosted troops are 3x more
    // resilient (take 1/3 damage), unboosted take full damage
    let defLossBoosted = 0;
    let defLossUnboosted = 0;
    if (boostedTroops > 0) {
      // Effective HP: boosted troops count 3x, unboosted count 1x
      const boostedEffectiveHP = boostedTroops * defenseMultiplier;
      const unboostedEffectiveHP = unboostedTroops;
      const lossFraction = Math.min(1, defLossRaw / def);

      // Apply loss proportionally to effective HP, then scale back
      defLossBoosted = Math.min(
        boostedTroops,
        (lossFraction * boostedEffectiveHP) / defenseMultiplier
      );
      defLossUnboosted = Math.min(unboostedTroops, lossFraction * unboostedEffectiveHP);
    } else {
      defLossUnboosted = defLossRaw;
    }

    const defLoss = defLossBoosted + defLossUnboosted;
    const atkLoss = Math.min(atk, totalDefPower / Math.max(atkPower, 1));

    atk = Math.max(0, atk - atkLoss);
    def = Math.max(0, def - defLoss);

    rounds.push({
      round,
      attackerDamageDealt: Math.floor(defLoss * 100),
      defenderDamageDealt: Math.floor(atkLoss * 100),
    });
  }

  return {
    attackerWon: def <= 0,
    attackerSurvivors: Math.round(atk * 100) / 100,
    defenderSurvivors: Math.round(def * 100) / 100,
    rounds,
  };
}
