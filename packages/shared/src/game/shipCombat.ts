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
 * Combat only triggers when at least one side is armed:
 *   - Unarmed vs unarmed: no combat occurs, all ships survive.
 *   - Armed vs unarmed: the unarmed fleet does not fight back. Each unarmed ship
 *     independently rolls against its owner's surrender_chance multiplied by
 *     the armed fleet owner's xeno_friendliness. Ships that surrender switch
 *     ownership to the armed fleet's owner; the rest are destroyed.
 *   - Armed vs armed: standard combat rounds as above.
 *
 * Pure function — no side effects, seeded random for testability.
 */

import type { Ship, CombatRound, BattleResult, BattleRoundLog } from '../types/ship.js';
import type { ShipComponent, ShipHullSize, ComponentEffects } from '../types/ship.js';
import {
  buildComponentMap,
  computeShipAttack,
  computeShipShield,
  computeShipCost,
} from '../config/shipComponents.js';

const MAX_ROUNDS = 20;

interface DefenseCombatShip extends Ship {
  _defenseScaledAttack: number;
  _defenseScaledShield: number;
  _defenseShotDamage: number;
  _defenseShotCount: number;
}

function isDefenseShip(ship: Ship): ship is DefenseCombatShip {
  return ship.id < 0 && '_defenseScaledAttack' in ship;
}

/** Returns true if at least one ship in the fleet has a weapon with attack > 0. */
function isFleetArmed(fleet: Ship[], componentConfigs: ShipComponent[]): boolean {
  return fleet.some((s) => {
    if (isDefenseShip(s)) return s._defenseScaledAttack > 0;
    return computeShipAttack(s.design?.components ?? [], componentConfigs) > 0;
  });
}

/**
 * Returns true if the fleet has at least one armed ship that is NOT on stand-down.
 * Stand-down ships do not initiate combat.
 */
function isFleetAggressive(fleet: Ship[], componentConfigs: ShipComponent[]): boolean {
  return fleet.some((s) => {
    if (isDefenseShip(s)) return s._defenseScaledAttack > 0 && !s.is_stand_down;
    return !s.is_stand_down && computeShipAttack(s.design?.components ?? [], componentConfigs) > 0;
  });
}

/**
 * Return the base damage of each shot a ship fires in one round.
 * Each weapon component is one shot; synthetic defense ships expose their
 * scaled battery shots directly.
 */
function getShotDamageValues(ship: Ship, componentConfigs: ShipComponent[]): number[] {
  if (isDefenseShip(ship)) {
    const count = Math.max(0, Math.floor(ship._defenseShotCount ?? 0));
    if (count > 0 && ship._defenseShotDamage > 0) {
      return Array.from({ length: count }, () => ship._defenseShotDamage);
    }
    return ship._defenseScaledAttack > 0 ? [ship._defenseScaledAttack] : [];
  }

  const compMap = buildComponentMap(componentConfigs);
  const shotDamages: number[] = [];
  for (const name of ship.design?.components ?? []) {
    const attack = Number(
      (compMap.get(name)?.effects as ComponentEffects | undefined)?.attack ?? 0
    );
    if (attack > 0) shotDamages.push(attack);
  }
  return shotDamages;
}

/**
 * Apply rolled shots to a fleet using focused fire.
 * Targets are prioritized by descending attack / effective time-to-kill ratio,
 * accounting for each target's shield against the firing fleet's shots. Ships
 * that can be destroyed quickly and deal high damage are eliminated first.
 * All shots are concentrated on the current priority target until it is
 * destroyed. Only actual hull damage is reported (shield absorption and
 * overkill are excluded).
 */
function applyShots(
  fleet: Ship[],
  shots: number[],
  rng: () => number,
  getAttack: (s: Ship) => number,
  getShield: (s: Ship) => number
): { fleet: Ship[]; actualDamage: number; absorbedDamage: number } {
  const updated = fleet.map((s) => ({ ...s }));
  const rolled = shots.map((base) => Math.floor(base * (0.5 + rng())));

  const targetOrder = updated
    .map((s, index) => {
      const shield = getShield(s);
      const effectiveDamagePerRound = shots.reduce(
        (sum, base) => sum + Math.max(0, base - shield),
        0
      );
      const priority =
        effectiveDamagePerRound > 0
          ? (getAttack(s) * effectiveDamagePerRound) / Math.max(s.hp, 1)
          : -Infinity;
      return { index, priority };
    })
    .sort((a, b) => b.priority - a.priority || a.index - b.index)
    .map((entry) => entry.index);

  let actualDamage = 0;
  let absorbedDamage = 0;
  let shotIndex = 0;
  for (const targetIndex of targetOrder) {
    if (shotIndex >= rolled.length) break;
    const target = updated[targetIndex];
    if (target.hp <= 0) continue;

    const shield = getShield(target);
    while (shotIndex < rolled.length && target.hp > 0) {
      const shot = rolled[shotIndex++];
      absorbedDamage += Math.min(shot, shield);
      const hpLoss = Math.max(0, shot - shield);
      if (hpLoss > 0) {
        const applied = Math.min(hpLoss, target.hp);
        target.hp -= applied;
        actualDamage += applied;
      }
    }
  }

  return { fleet: updated, actualDamage, absorbedDamage };
}

function resolveRound(
  attackers: Ship[],
  defenders: Ship[],
  rng: () => number,
  componentConfigs: ShipComponent[]
): { attackers: Ship[]; defenders: Ship[]; round: CombatRound } {
  const getAttack = (s: Ship): number => {
    if (isDefenseShip(s)) return s._defenseScaledAttack;
    return computeShipAttack(s.design?.components ?? [], componentConfigs);
  };
  const getShield = (s: Ship): number => {
    if (isDefenseShip(s)) return s._defenseScaledShield;
    return computeShipShield(s.design?.components ?? [], componentConfigs);
  };

  const attackerShots = attackers.flatMap((s) => getShotDamageValues(s, componentConfigs));
  const defenderShots = defenders.flatMap((s) => getShotDamageValues(s, componentConfigs));

  const defenderResult = applyShots(defenders, attackerShots, rng, getAttack, getShield);
  const attackerResult = applyShots(attackers, defenderShots, rng, getAttack, getShield);

  return {
    attackers: attackerResult.fleet,
    defenders: defenderResult.fleet,
    round: {
      attackerDamage: defenderResult.actualDamage,
      defenderDamage: attackerResult.actualDamage,
      attackerDamageAbsorbed: defenderResult.absorbedDamage,
      defenderDamageAbsorbed: attackerResult.absorbedDamage,
    },
  };
}

/**
 * Resolve an encounter where an armed fleet meets an unarmed fleet.
 * Each unarmed ship independently rolls against its owner's surrender_chance
 * multiplied by the armed fleet owner's xeno_friendliness (capped at 1.0).
 * Ships that surrender switch owner_id to the armed fleet's owner; the rest
 * are destroyed. The armed fleet takes no damage.
 */
function resolveSurrenderEncounter(
  armedFleet: Ship[],
  unarmedFleet: Ship[],
  armedIsAttacker: boolean,
  surrenderChances: Record<number, number>,
  xenoFriendliness: Record<number, number>,
  starName: string,
  starId: number | null,
  rng: () => number,
  componentConfigs: ShipComponent[],
  hullConfigs: ShipHullSize[]
): { battle: BattleResult; capturedShips: Ship[] } {
  const surrendered: Ship[] = [];
  const surrenderLog: {
    shipId: number;
    shipName: string;
    previousOwnerId: number;
    newOwnerId: number;
    ppCost: number;
  }[] = [];
  const destroyedUnarmed: { shipId: number; shipName: string }[] = [];
  const armedOwnerId = armedFleet[0]?.owner_id ?? 0;
  const armedXeno = xenoFriendliness[armedOwnerId] ?? 1.0;

  for (const ship of unarmedFleet) {
    if (ship.id < 0) {
      destroyedUnarmed.push({ shipId: ship.id, shipName: ship.name });
      continue;
    }
    const baseChance = surrenderChances[ship.owner_id] ?? 0.2;
    const effectiveChance = Math.min(1, baseChance * armedXeno);
    if (rng() < effectiveChance) {
      const captured = { ...ship, owner_id: armedOwnerId };
      surrendered.push(captured);
      const ppCost = ship.design
        ? computeShipCost(
            ship.design.hull_size,
            ship.design.components,
            hullConfigs,
            componentConfigs
          )
        : 0;
      surrenderLog.push({
        shipId: ship.id,
        shipName: ship.name,
        previousOwnerId: ship.owner_id,
        newOwnerId: armedOwnerId,
        ppCost,
      });
    } else {
      destroyedUnarmed.push({ shipId: ship.id, shipName: ship.name });
    }
  }

  const unarmedOwnerId = unarmedFleet[0]?.owner_id ?? 0;
  const armedSurvivors = armedFleet.map((s) => ({
    shipId: s.id,
    shipName: s.name,
    hp: s.hp,
    maxHp: s.max_hp,
  }));

  const battle: BattleResult = {
    star_id: starId,
    starName,
    attackerOwnerId: armedIsAttacker ? armedOwnerId : unarmedOwnerId,
    defenderOwnerId: armedIsAttacker ? unarmedOwnerId : armedOwnerId,
    rounds: [],
    attackerSurvivors: armedIsAttacker ? armedSurvivors : [],
    defenderSurvivors: armedIsAttacker ? [] : armedSurvivors,
    attackerRetreated: false,
    defenderRetreated: false,
    winnerOwnerId: armedOwnerId,
    interceptingPlayerId: null,
    isClearAttack: false,
    surrenderedShips: surrenderLog,
    destroyedUnarmedShips: destroyedUnarmed.length > 0 ? destroyedUnarmed : undefined,
  };

  return { battle, capturedShips: surrendered };
}

/**
 * Merge surrenderedShips into the last battle for the same star, or push
 * a new battle entry if no matching battle exists.
 */
function mergeOrPushBattle(battles: BattleResult[], battle: BattleResult): void {
  if (battles.length > 0 && battles[battles.length - 1].star_id === battle.star_id) {
    const last = battles[battles.length - 1];
    const mergedSurrendered = [
      ...(last.surrenderedShips ?? []),
      ...(battle.surrenderedShips ?? []),
    ];
    last.surrenderedShips = mergedSurrendered.length > 0 ? mergedSurrendered : undefined;
    const mergedDestroyed = [
      ...(last.destroyedUnarmedShips ?? []),
      ...(battle.destroyedUnarmedShips ?? []),
    ];
    last.destroyedUnarmedShips = mergedDestroyed.length > 0 ? mergedDestroyed : undefined;
  } else {
    battles.push(battle);
  }
}

// ─── Combat loop ─────────────────────────────────────────────────────────

/** Internal result of running the combat rounds. */
interface CombatLoopResult {
  attackerSurvivors: Ship[];
  defenderSurvivors: Ship[];
  attackerRetreated: boolean;
  defenderRetreated: boolean;
  rounds: CombatRound[];
  battleRounds: BattleRoundLog[];
}

/**
 * Core combat round loop shared by detailed combat resolution.
 */
function runCombatLoop(
  attackers: Ship[],
  defenders: Ship[],
  componentConfigs: ShipComponent[],
  rng: () => number
): CombatLoopResult {
  let atk = attackers.map((s) => ({ ...s }));
  let defn = defenders.map((s) => ({ ...s }));

  const rounds: CombatRound[] = [];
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

    rounds.push(result.round);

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
      attackerDamageAbsorbed: result.round.attackerDamageAbsorbed,
      defenderDamageAbsorbed: result.round.defenderDamageAbsorbed,
      attackerShipsDestroyed: atkDestroyed,
      defenderShipsDestroyed: defDestroyed,
    });

    if (atk.length === 0 || defn.length === 0) break;
  }

  const attackerSurvivors = [...atk, ...attackers.filter((s) => s.is_retreating && s.hp > 0)];
  const defenderSurvivors = [...defn, ...defenders.filter((s) => s.is_retreating && s.hp > 0)];

  return {
    attackerSurvivors,
    defenderSurvivors,
    rounds,
    battleRounds,
    attackerRetreated,
    defenderRetreated,
  };
}

/** Survivor entry for battle results. */
type SurvivorEntry = { shipId: number; shipName: string; hp: number; maxHp: number };

function shipsToSurvivors(ships: Ship[]): SurvivorEntry[] {
  return ships.map((s) => ({ shipId: s.id, shipName: s.name, hp: s.hp, maxHp: s.max_hp }));
}

function determineWinner(
  atkSurvivors: SurvivorEntry[],
  defSurvivors: SurvivorEntry[],
  attackers: Ship[],
  defenders: Ship[]
): number | null {
  if (atkSurvivors.length === 0 && defSurvivors.length === 0) return null;
  if (atkSurvivors.length === 0) return defenders[0]?.owner_id ?? null;
  if (defSurvivors.length === 0) return attackers[0]?.owner_id ?? null;
  return null;
}

/**
 * Resolve combat between two fleets (detailed -- BattleResult with logs).
 */
export function resolveCombatDetailed(
  attackers: Ship[],
  defenders: Ship[],
  componentConfigs: ShipComponent[],
  starName: string,
  starId: number | null,
  interceptingPlayerId: number | null,
  rng: () => number = Math.random,
  isClearAttack: boolean = false
): BattleResult {
  const loop = runCombatLoop(attackers, defenders, componentConfigs, rng);

  const attackerSurvivors = shipsToSurvivors(loop.attackerSurvivors);
  const defenderSurvivors = shipsToSurvivors(loop.defenderSurvivors);
  const winnerOwnerId = determineWinner(attackerSurvivors, defenderSurvivors, attackers, defenders);

  return {
    star_id: starId,
    starName,
    attackerOwnerId: attackers[0]?.owner_id ?? 0,
    defenderOwnerId: defenders[0]?.owner_id ?? 0,
    rounds: loop.battleRounds,
    attackerSurvivors,
    defenderSurvivors,
    attackerRetreated: loop.attackerRetreated,
    defenderRetreated: loop.defenderRetreated,
    winnerOwnerId,
    interceptingPlayerId,
    isClearAttack,
  };
}

// ─── Survivor pass ───────────────────────────────────────────────────────

/** Shared iteration logic for post-combat surrender resolution. */
function runSurvivorPassCore(
  survivors: Map<number, Ship[]>,
  ownerIds: number[],
  componentConfigs: ShipComponent[],
  hullConfigs: ShipHullSize[],
  surrenderChances: Record<number, number>,
  xenoFriendliness: Record<number, number>,
  starName: string,
  starId: number | null,
  rng: () => number,
  combatHappened: boolean,
  battles: BattleResult[],
  canFight?: (ownerA: number, ownerB: number) => boolean
): void {
  const unarmedOwners = new Set(
    ownerIds.filter((oid) => {
      const fleet = survivors.get(oid) ?? [];
      return fleet.length > 0 && !isFleetArmed(fleet, componentConfigs);
    })
  );
  const armedExists = ownerIds.some((oid) => {
    const fleet = survivors.get(oid) ?? [];
    return fleet.length > 0 && isFleetArmed(fleet, componentConfigs);
  });

  if (!combatHappened) return;

  for (const uid of unarmedOwners) {
    if (!armedExists) {
      survivors.set(uid, []);
      continue;
    }

    for (const ownerId of ownerIds) {
      if (ownerId === uid) continue;
      if (canFight && !canFight(uid, ownerId)) continue;
      const opp = survivors.get(ownerId) ?? [];
      if (opp.length === 0 || !isFleetArmed(opp, componentConfigs)) continue;

      const { battle, capturedShips } = resolveSurrenderEncounter(
        opp,
        survivors.get(uid) ?? [],
        false,
        surrenderChances,
        xenoFriendliness,
        starName,
        starId,
        rng,
        componentConfigs,
        hullConfigs
      );

      mergeOrPushBattle(battles, battle);
      survivors.set(ownerId, [...opp, ...capturedShips]);
      survivors.set(uid, []);
      break;
    }
  }
}

// ─── Location combat ─────────────────────────────────────────────────────

interface LocationCombatOpts {
  componentConfigs: ShipComponent[];
  hullConfigs: ShipHullSize[];
  surrenderChances: Record<number, number>;
  xenoFriendliness: Record<number, number>;
  rng: () => number;
  starName: string;
  starId: number | null;
  canFight?: (ownerA: number, ownerB: number) => boolean;
}

function applyBattleSurvivors(
  survivors: Map<number, Ship[]>,
  attackerOwnerId: number,
  attackerFleet: Ship[],
  defenderOwnerId: number,
  defenderFleet: Ship[],
  battle: BattleResult
): void {
  const attackerSurvivorMap = new Map(battle.attackerSurvivors.map((s) => [s.shipId, s]));
  const defenderSurvivorMap = new Map(battle.defenderSurvivors.map((s) => [s.shipId, s]));
  survivors.set(
    attackerOwnerId,
    attackerFleet
      .filter((s) => attackerSurvivorMap.has(s.id))
      .map((s) => ({ ...s, hp: attackerSurvivorMap.get(s.id)!.hp }))
  );
  survivors.set(
    defenderOwnerId,
    defenderFleet
      .filter((s) => defenderSurvivorMap.has(s.id))
      .map((s) => ({ ...s, hp: defenderSurvivorMap.get(s.id)!.hp }))
  );
}

/**
 * Group ships at a location by owner, resolve all pairwise combats, and
 * return both survivors and detailed battle logs.
 */
export function resolveLocationCombatDetailed(
  ships: Ship[],
  componentConfigs: ShipComponent[],
  starName: string,
  starId: number,
  surrenderChances: Record<number, number> = {},
  xenoFriendliness: Record<number, number> = {},
  rng: () => number = Math.random,
  hullConfigs: ShipHullSize[] = [],
  canFight?: (ownerA: number, ownerB: number) => boolean
): { survivors: Ship[]; battles: BattleResult[] } {
  return resolveLocationCombatCore(ships, {
    componentConfigs,
    hullConfigs,
    surrenderChances,
    xenoFriendliness,
    rng,
    starName,
    starId,
    canFight,
  });
}

function resolveLocationCombatCore(
  ships: Ship[],
  opts: LocationCombatOpts
): { survivors: Ship[]; battles: BattleResult[] } {
  const {
    componentConfigs,
    hullConfigs,
    surrenderChances,
    xenoFriendliness,
    rng,
    starName,
    starId,
    canFight,
  } = opts;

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
  let combatHappened = false;

  for (let i = 0; i < ownerIds.length; i++) {
    for (let j = i + 1; j < ownerIds.length; j++) {
      if (canFight && !canFight(ownerIds[i], ownerIds[j])) continue;
      const atkFleet = survivors.get(ownerIds[i]) ?? [];
      const defFleet = survivors.get(ownerIds[j]) ?? [];

      if (atkFleet.length === 0 || defFleet.length === 0) continue;

      const atkArmed = isFleetArmed(atkFleet, componentConfigs);
      const defArmed = isFleetArmed(defFleet, componentConfigs);
      const atkAggressive = isFleetAggressive(atkFleet, componentConfigs);
      const defAggressive = isFleetAggressive(defFleet, componentConfigs);

      // Neither side can initiate combat
      if (!atkArmed && !defArmed) {
        continue;
      }
      // Both sides armed but neither has aggressive ships (all on stand-down)
      if (!atkAggressive && !defAggressive) {
        continue;
      } else if (atkAggressive && !defAggressive) {
        // i has aggressive armed ships, j has only stand-down or unarmed
        combatHappened = true;
        if (defArmed) {
          // j has stand-down armed ships that will fight back defensively
          const battle = resolveCombatDetailed(
            atkFleet,
            defFleet,
            componentConfigs,
            starName,
            starId,
            null,
            rng,
            true
          );
          battles.push(battle);
          applyBattleSurvivors(survivors, ownerIds[i], atkFleet, ownerIds[j], defFleet, battle);
        } else {
          const { battle, capturedShips } = resolveSurrenderEncounter(
            atkFleet,
            defFleet,
            true,
            surrenderChances,
            xenoFriendliness,
            starName,
            starId,
            rng,
            componentConfigs,
            hullConfigs
          );
          mergeOrPushBattle(battles, battle);
          survivors.set(ownerIds[i], [...atkFleet, ...capturedShips]);
          survivors.set(ownerIds[j], []);
        }
      } else if (!atkAggressive && defAggressive) {
        // j has aggressive armed ships, i has only stand-down or unarmed
        combatHappened = true;
        if (atkArmed) {
          // i has stand-down armed ships that will fight back defensively
          const battle = resolveCombatDetailed(
            defFleet,
            atkFleet,
            componentConfigs,
            starName,
            starId,
            null,
            rng,
            true
          );
          battles.push(battle);
          applyBattleSurvivors(survivors, ownerIds[j], defFleet, ownerIds[i], atkFleet, battle);
        } else {
          const { battle, capturedShips } = resolveSurrenderEncounter(
            defFleet,
            atkFleet,
            false,
            surrenderChances,
            xenoFriendliness,
            starName,
            starId,
            rng,
            componentConfigs,
            hullConfigs
          );
          mergeOrPushBattle(battles, battle);
          survivors.set(ownerIds[j], [...defFleet, ...capturedShips]);
          survivors.set(ownerIds[i], []);
        }
      } else {
        // both sides have aggressive ships
        combatHappened = true;
        const battle = resolveCombatDetailed(
          atkFleet,
          defFleet,
          componentConfigs,
          starName,
          starId,
          null,
          rng,
          false
        );
        battles.push(battle);
        applyBattleSurvivors(survivors, ownerIds[i], atkFleet, ownerIds[j], defFleet, battle);
      }
    }
  }

  runSurvivorPassCore(
    survivors,
    ownerIds,
    componentConfigs,
    hullConfigs,
    surrenderChances,
    xenoFriendliness,
    starName,
    starId,
    rng,
    combatHappened,
    battles,
    canFight
  );

  return { survivors: [...survivors.values()].flat(), battles };
}

// ─── Orphan survivors ─────────────────────────────────────────────────────

/**
 * Resolve surrender for ships whose owner has no armed presence in the
 * star system. Used as a post-combat cleanup for orphaned troop transports
 * at planet orbits.
 */
export function resolveOrphanSurvivors(
  orphanShips: Ship[],
  armedOpponents: Ship[],
  componentConfigs: ShipComponent[],
  surrenderChances: Record<number, number>,
  xenoFriendliness: Record<number, number>,
  starName: string,
  starId: number,
  rng: () => number = Math.random,
  hullConfigs: ShipHullSize[] = [],
  canFight?: (ownerA: number, ownerB: number) => boolean
): { battles: BattleResult[]; survivors: Ship[] } {
  if (orphanShips.length === 0) return { battles: [], survivors: [] };
  if (armedOpponents.length === 0) return { battles: [], survivors: [] };

  const batches = new Map<number, Ship[]>();
  for (const ship of orphanShips) {
    const list = batches.get(ship.owner_id) ?? [];
    list.push(ship);
    batches.set(ship.owner_id, list);
  }

  const battles: BattleResult[] = [];
  const survivors: Ship[] = [];

  for (const [orphanOwnerId, orphanFleet] of batches) {
    for (const oppShip of armedOpponents) {
      if (oppShip.owner_id === orphanOwnerId) continue;
      if (canFight && !canFight(orphanOwnerId, oppShip.owner_id)) continue;
      const armedFleet = armedOpponents.filter((s) => s.owner_id === oppShip.owner_id);
      if (armedFleet.length === 0) continue;

      const { battle, capturedShips } = resolveSurrenderEncounter(
        armedFleet,
        orphanFleet,
        false,
        surrenderChances,
        xenoFriendliness,
        starName,
        starId,
        rng,
        componentConfigs,
        hullConfigs
      );
      battles.push(battle);
      survivors.push(...capturedShips);
      break;
    }
  }

  return { battles, survivors };
}
