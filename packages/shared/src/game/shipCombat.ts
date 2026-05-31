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

import type { Ship, CombatResult, CombatRound, BattleResult, BattleRoundLog } from '../types/ship.js';
import type { ShipComponent } from '../types/ship.js';
import { computeShipAttack } from '../config/shipComponents.js';

const MAX_ROUNDS = 20;

function resolveRound(
  attackers: Ship[],
  defenders: Ship[],
  rng: () => number,
  componentConfigs: ShipComponent[],
): { attackers: Ship[]; defenders: Ship[]; round: CombatRound } {
  const attackerPower = attackers.reduce((sum, s) => {
    return sum + computeShipAttack(s.design?.components ?? [], componentConfigs) * (0.5 + rng());
  }, 0);

  const defenderPower = defenders.reduce((sum, s) => {
    return sum + computeShipAttack(s.design?.components ?? [], componentConfigs) * (0.5 + rng());
  }, 0);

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

export function resolveCombatDetailed(
  attackers: Ship[],
  defenders: Ship[],
  componentConfigs: ShipComponent[],
  starName: string,
  starId: number | null,
  interceptingPlayerId: number | null,
  rng: () => number = Math.random,
): BattleResult {
  let atk = attackers.map((s) => ({ ...s }));
  let defn = defenders.map((s) => ({ ...s }));
  const battleRounds: BattleRoundLog[] = [];

  let attackerRetreated = false;
  let defenderRetreated = false;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const retreatingAttackers = atk.filter((s) => s.is_retreating);
    const retreatingDefenders = defn.filter((s) => s.is_retreating);

    atk = atk.filter((s) => !s.is_retreating);
    defn = defn.filter((s) => !s.is_retreating);

    if (retreatingAttackers.length > 0) attackerRetreated = true;
    if (retreatingDefenders.length > 0) defenderRetreated = true;

    if (atk.length === 0 || defn.length === 0) break;

    const result = resolveRound(atk, defn, rng, componentConfigs);
    atk = result.attackers;
    defn = result.defenders;

    const atkDestroyed: { shipId: number; shipName: string }[] = [];
    const defDestroyed: { shipId: number; shipName: string }[] = [];

    atk = atk.filter((s) => {
      if (s.hp <= 0) {
        atkDestroyed.push({ shipId: s.id, shipName: s.name });
        return false;
      }
      return true;
    });

    defn = defn.filter((s) => {
      if (s.hp <= 0) {
        defDestroyed.push({ shipId: s.id, shipName: s.name });
        return false;
      }
      return true;
    });

    battleRounds.push({
      round: round + 1,
      attackerDamageDealt: result.round.attackerDamage,
      defenderDamageDealt: result.round.defenderDamage,
      attackerShipsDestroyed: atkDestroyed,
      defenderShipsDestroyed: defDestroyed,
    });

    if (atk.length === 0 || defn.length === 0) break;
  }

  const allAttackerSurvivors = [
    ...atk,
    ...attackers.filter((s) => s.is_retreating && s.hp > 0),
  ].map((s) => ({
    shipId: s.id,
    shipName: s.name,
    hp: s.hp,
    maxHp: s.max_hp,
  }));

  const allDefenderSurvivors = [
    ...defn,
    ...defenders.filter((s) => s.is_retreating && s.hp > 0),
  ].map((s) => ({
    shipId: s.id,
    shipName: s.name,
    hp: s.hp,
    maxHp: s.max_hp,
  }));

  let winnerOwnerId: number | null = null;
  if (allAttackerSurvivors.length === 0 && allDefenderSurvivors.length === 0) {
    winnerOwnerId = null;
  } else if (allAttackerSurvivors.length === 0) {
    winnerOwnerId = defenders[0]?.owner_id ?? null;
  } else if (allDefenderSurvivors.length === 0) {
    winnerOwnerId = attackers[0]?.owner_id ?? null;
  } else {
    winnerOwnerId = null;
  }

  return {
    star_id: starId,
    starName,
    attackerOwnerId: attackers[0]?.owner_id ?? 0,
    defenderOwnerId: defenders[0]?.owner_id ?? 0,
    rounds: battleRounds,
    attackerSurvivors: allAttackerSurvivors,
    defenderSurvivors: allDefenderSurvivors,
    attackerRetreated,
    defenderRetreated,
    winnerOwnerId,
    interceptingPlayerId,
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
  let defn = [...defenders];
  const rounds: CombatRound[] = [];

  let attackerRetreated = false;
  let defenderRetreated = false;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const retreatingAttackers = atk.filter((s) => s.is_retreating);
    const retreatingDefenders = defn.filter((s) => s.is_retreating);

    atk = atk.filter((s) => !s.is_retreating);
    defn = defn.filter((s) => !s.is_retreating);

    if (retreatingAttackers.length > 0) attackerRetreated = true;
    if (retreatingDefenders.length > 0) defenderRetreated = true;

    if (atk.length === 0 || defn.length === 0) break;

    const result = resolveRound(atk, defn, rng, componentConfigs);
    atk = result.attackers;
    defn = result.defenders;
    rounds.push(result.round);

    atk = atk.filter((s) => s.hp > 0);
    defn = defn.filter((s) => s.hp > 0);

    if (atk.length === 0 || defn.length === 0) break;
  }

  const attackerSurvivors = [
    ...atk,
    ...attackers.filter((s) => s.is_retreating && s.hp > 0),
  ];
  const defenderSurvivors = [
    ...defn,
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
 * Returns surviving ships.
 *
 * @param ships  All ships at a given location.
 * @param rng    Optional RNG for testing.
 */
export function resolveLocationCombat(
  ships: Ship[],
  componentConfigs: ShipComponent[],
  rng: () => number = Math.random,
): Ship[] {
  const byOwner = new Map<number, Ship[]>();
  for (const ship of ships) {
    const fleet = byOwner.get(ship.owner_id) ?? [];
    fleet.push(ship);
    byOwner.set(ship.owner_id, fleet);
  }

  const ownerIds = [...byOwner.keys()];
  if (ownerIds.length <= 1) return ships;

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

/**
 * Group ships at a location by owner, resolve all pairwise combats, and
 * return both survivors and detailed battle logs.
 *
 * @param ships       All ships at a given location.
 * @param starName    Human-readable star name for display.
 * @param starId      Star system id.
 * @param rng         Optional RNG for testing.
 * @returns Surviving ships and array of BattleResult for each engagement.
 */
export function resolveLocationCombatDetailed(
  ships: Ship[],
  componentConfigs: ShipComponent[],
  starName: string,
  starId: number,
  rng: () => number = Math.random,
): { survivors: Ship[]; battles: BattleResult[] } {
  const byOwner = new Map<number, Ship[]>();
  for (const ship of ships) {
    const fleet = byOwner.get(ship.owner_id) ?? [];
    fleet.push(ship);
    byOwner.set(ship.owner_id, fleet);
  }

  const ownerIds = [...byOwner.keys()];
  if (ownerIds.length <= 1) return { survivors: ships, battles: [] };

  const survivors = new Map(byOwner);
  const battles: BattleResult[] = [];

  for (let i = 0; i < ownerIds.length; i++) {
    for (let j = i + 1; j < ownerIds.length; j++) {
      const atkFleet = survivors.get(ownerIds[i]) ?? [];
      const defFleet = survivors.get(ownerIds[j]) ?? [];

      if (atkFleet.length === 0 || defFleet.length === 0) continue;

      const battle = resolveCombatDetailed(
        atkFleet, defFleet, componentConfigs,
        starName, starId, null, rng,
      );
      battles.push(battle);

      const atkSurvivorMap = new Map(battle.attackerSurvivors.map((s) => [s.shipId, s]));
      const defSurvivorMap = new Map(battle.defenderSurvivors.map((s) => [s.shipId, s]));

      survivors.set(ownerIds[i], atkFleet.filter((s) => atkSurvivorMap.has(s.id)).map((s) => ({
        ...s,
        hp: atkSurvivorMap.get(s.id)!.hp,
      })));
      survivors.set(ownerIds[j], defFleet.filter((s) => defSurvivorMap.has(s.id)).map((s) => ({
        ...s,
        hp: defSurvivorMap.get(s.id)!.hp,
      })));
    }
  }

  return {
    survivors: [...survivors.values()].flat(),
    battles,
  };
}
