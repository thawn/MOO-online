/**
 * Ship combat resolution.
 *
 * When ships from opposing players occupy the same location at end of turn,
 * combat is resolved in rounds. Each round:
 *   - Each ship with weapons rolls an attack: attack_power * random(0.5, 1.5)
 *   - Total attacker damage is spread evenly across defenders, and vice versa.
 *   - Ships with hp <= 0 are destroyed.
 *   - Ships flagged is_retreating exit combat before the round if not destroyed.
 *
 * Combat continues until one or both sides are eliminated or have retreated.
 *
 * Pure function — no side effects, seeded random for testability.
 */

import type { Ship, CombatResult, CombatRound } from '../types/ship.js';
import type { ShipComponent } from '../types/ship.js';
import { computeShipAttack } from '../config/shipComponents.js';

/** Maximum rounds before combat ends in a draw (prevents infinite loops) */
const MAX_ROUNDS = 20;

/**
 * Resolve one round of combat.
 *
 * @param attackers Ships on the attacking side (own ships or first group).
 * @param defenders Ships on the defending side.
 * @param rng       Random number generator (returns 0–1); injectable for tests.
 */
function resolveRound(
  attackers: Ship[],
  defenders: Ship[],
  rng: () => number,
  componentConfigs: ShipComponent[],
): { attackers: Ship[]; defenders: Ship[]; round: CombatRound } {
  // Calculate total attack for each side
  const attackerPower = attackers.reduce((sum, s) => {
    return sum + computeShipAttack(s.design?.components ?? [], componentConfigs) * (0.5 + rng());
  }, 0);

  const defenderPower = defenders.reduce((sum, s) => {
    return sum + computeShipAttack(s.design?.components ?? [], componentConfigs) * (0.5 + rng());
  }, 0);

  // Apply damage: spread evenly across targets (simplified model)
  const applyDamage = (fleet: Ship[], totalDamage: number): Ship[] => {
    if (fleet.length === 0 || totalDamage <= 0) return fleet;
    const dmgPerShip = totalDamage / fleet.length;
    return fleet.map((s) => ({ ...s, hp: Math.max(0, s.hp - Math.floor(dmgPerShip)) }));
  };

  const updatedDefenders = applyDamage(defenders, attackerPower);
  const updatedAttackers = applyDamage(attackers, defenderPower);

  return {
    attackers: updatedAttackers,
    defenders: updatedDefenders,
    round: {
      attackerDamage: Math.floor(attackerPower),
      defenderDamage: Math.floor(defenderPower),
    },
  };
}

/**
 * Resolve combat between two fleets.
 *
 * @param attackers  Ships belonging to the first player at the location.
 * @param defenders  Ships belonging to the second player at the location.
 * @param rng        Optional RNG (defaults to Math.random). Inject for tests.
 * @returns CombatResult with survivors and round log.
 */
export function resolveCombat(
  attackers: Ship[],
  defenders: Ship[],
  componentConfigs: ShipComponent[],
  rng: () => number = Math.random,
): CombatResult {
  let atk = [...attackers];
  let def = [...defenders];
  const rounds: CombatRound[] = [];

  let attackerRetreated = false;
  let defenderRetreated = false;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    // Remove retreating ships before this round
    const retreatingAttackers = atk.filter((s) => s.is_retreating);
    const retreatingDefenders = def.filter((s) => s.is_retreating);

    atk = atk.filter((s) => !s.is_retreating);
    def = def.filter((s) => !s.is_retreating);

    if (retreatingAttackers.length > 0) attackerRetreated = true;
    if (retreatingDefenders.length > 0) defenderRetreated = true;

    // If either side is now empty, combat ends
    if (atk.length === 0 || def.length === 0) break;

    const result = resolveRound(atk, def, rng, componentConfigs);
    atk = result.attackers;
    def = result.defenders;
    rounds.push(result.round);

    // Remove destroyed ships
    atk = atk.filter((s) => s.hp > 0);
    def = def.filter((s) => s.hp > 0);

    if (atk.length === 0 || def.length === 0) break;
  }

  // Combine survivors with retreated ships (retreated ships survive)
  const attackerSurvivors = [
    ...atk,
    ...attackers.filter((s) => s.is_retreating && s.hp > 0),
  ];
  const defenderSurvivors = [
    ...def,
    ...defenders.filter((s) => s.is_retreating && s.hp > 0),
  ];

  return {
    attackerSurvivors,
    defenderSurvivors,
    rounds,
    attackerRetreated,
    defenderRetreated,
  };
}

/**
 * Group ships at a location by owner and resolve all pairwise combats.
 * Returns a map of owner_id → surviving ships.
 *
 * @param ships  All ships at a given location.
 * @param rng    Optional RNG for testing.
 */
export function resolveLocationCombat(
  ships: Ship[],
  componentConfigs: ShipComponent[],
  rng: () => number = Math.random,
): Ship[] {
  // Group by owner
  const byOwner = new Map<number, Ship[]>();
  for (const ship of ships) {
    const fleet = byOwner.get(ship.owner_id) ?? [];
    fleet.push(ship);
    byOwner.set(ship.owner_id, fleet);
  }

  const ownerIds = [...byOwner.keys()];
  if (ownerIds.length <= 1) return ships; // No combat if single owner

  // All vs all: treat owner[0] as attacker, rest as defenders (simplified)
  // For >2 players, iterate pairwise
  const survivors = new Map(byOwner);

  for (let i = 0; i < ownerIds.length; i++) {
    for (let j = i + 1; j < ownerIds.length; j++) {
      const atkId = ownerIds[i];
      const defId = ownerIds[j];

      const atkFleet = survivors.get(atkId) ?? [];
      const defFleet = survivors.get(defId) ?? [];

      if (atkFleet.length === 0 || defFleet.length === 0) continue;

      const result = resolveCombat(atkFleet, defFleet, componentConfigs, rng);
      survivors.set(atkId, result.attackerSurvivors);
      survivors.set(defId, result.defenderSurvivors);
    }
  }

  return [...survivors.values()].flat();
}
