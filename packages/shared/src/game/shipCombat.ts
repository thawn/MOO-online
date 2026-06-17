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

import type { Ship, CombatResult, CombatRound, BattleResult, BattleRoundLog, ShipDesign, ComponentEffects } from '../types/ship.js';
import type { ShipComponent, ShipHullSize } from '../types/ship.js';
import { computeShipAttack } from '../config/shipComponents.js';

const MAX_ROUNDS = 20;

/**
 * Extended Ship type for synthetic planetary defense ships.
 */
interface DefenseShip extends Ship {
  _defensePlanetId: number;
  _defenseScaledAttack: number;
  _defenseOriginalHp: number;
}

/**
 * Battleship design components used as the reference for planetary defense
 * synthetic ship stats.  Matches the default 'Battleship' design from schema.
 */
const BATTLESHIP_HULL = 'huge';
const BATTLESHIP_COMPONENTS = [
  'ftl_drive',
  'weapon_laser', 'weapon_laser', 'weapon_laser',
  'armor_plating', 'armor_plating', 'armor_plating',
];

/**
 * Compute per-unit stats of a battleship (the reference ship for planetary
 * defense).  Returns `{ hp, attack }` for one unit of defense.
 */
function computeBattleshipStats(
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
): { hp: number; attack: number } {
  const hull = hullConfigs.find((h) => h.name === BATTLESHIP_HULL);
  if (!hull) return { hp: 220, attack: 6 }; // fallback

  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  const hp = BATTLESHIP_COMPONENTS.reduce(
    (sum, c) => sum + ((compMap.get(c)?.effects as ComponentEffects | undefined)?.hp_bonus ?? 0),
    hull.base_hp,
  );
  const attack = computeShipAttack(BATTLESHIP_COMPONENTS, componentConfigs);
  return { hp, attack };
}

/**
 * Create a synthetic "planetary defense" ship representing a planet's defense
 * installations.  The ship behaves like `defense` × battleship in space combat
 * (scaled HP and attack).  The ship ID is negative so it can be distinguished
 * from real ships.
 */
function createDefenseShip(
  planetId: number,
  planetName: string,
  planetOwnerId: number,
  defense: number,
  starId: number,
  battleshipStats: { hp: number; attack: number },
): DefenseShip {
  const hp = Math.round(defense * battleshipStats.hp * 100) / 100;
  const scaledAttack = Math.round(defense * battleshipStats.attack * 100) / 100;
  return {
    id: -planetId,
    owner_id: planetOwnerId,
    name: `[PD] ${planetName}`,
    design_id: 0,
    hp,
    max_hp: hp,
    location_type: 'star',
    location_id: starId,
    is_retreating: false,
    is_blockading: false,
    fleet_id: null,
    dispatched_this_turn: 0,
    dest_star_id: null,
    origin_x: null,
    origin_y: null,
    transit_progress: 0,
    design: undefined,
    _defensePlanetId: planetId,
    _defenseScaledAttack: scaledAttack,
    _defenseOriginalHp: hp,
  };
}

/**
 * Check if a ship is a synthetic planetary defense ship.
 */
function isDefenseShip(ship: Ship | DefenseShip): ship is DefenseShip {
  return ship.id < 0;
}

/** Returns true if at least one ship in the fleet has a weapon with attack > 0. */
function isFleetArmed(fleet: (Ship | DefenseShip)[], componentConfigs: ShipComponent[]): boolean {
  return fleet.some((s) => {
    if (isDefenseShip(s)) return s._defenseScaledAttack > 0;
    return computeShipAttack(s.design?.components ?? [], componentConfigs) > 0;
  });
}

function resolveRound(
  attackers: (Ship | DefenseShip)[],
  defenders: (Ship | DefenseShip)[],
  rng: () => number,
  componentConfigs: ShipComponent[],
): { attackers: (Ship | DefenseShip)[]; defenders: (Ship | DefenseShip)[]; round: CombatRound } {
  const getAttack = (s: Ship | DefenseShip): number => {
    if (isDefenseShip(s)) return s._defenseScaledAttack;
    return computeShipAttack(s.design?.components ?? [], componentConfigs);
  };

  const attackerPower = attackers.reduce((sum, s) => {
    return sum + getAttack(s) * (0.5 + rng());
  }, 0);

  const defenderPower = defenders.reduce((sum, s) => {
    return sum + getAttack(s) * (0.5 + rng());
  }, 0);

  const applyDamage = (fleet: (Ship | DefenseShip)[], totalDamage: number): (Ship | DefenseShip)[] => {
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
 * Resolve an encounter where an armed fleet meets an unarmed fleet.
 * Each unarmed ship independently rolls against its owner's surrender_chance
 * multiplied by the armed fleet owner's xeno_friendliness (capped at 1.0).
 * Ships that surrender switch owner_id to the armed fleet's owner; the rest
 * are destroyed. The armed fleet takes no damage.
 *
 * @param armedFleet        Ships belonging to the armed player.
 * @param unarmedFleet      Ships belonging to the unarmed player.
 * @param armedIsAttacker   Whether the armed fleet is the "attacker" (for result labelling).
 * @param surrenderChances  Map of owner_id → base surrender probability (0-1).
 * @param xenoFriendliness  Map of owner_id → xeno_friendliness multiplier of the armed fleet owner.
 * @param starName          Star name for the BattleResult.
 * @param starId            Star id for the BattleResult.
 * @param rng               Random number generator.
 * @returns BattleResult with surrender info; no combat rounds are generated.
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
): { battle: BattleResult; capturedShips: Ship[] } {
  const surrendered: Ship[] = [];
  const surrenderLog: { shipId: number; shipName: string; newOwnerId: number }[] = [];
  const destroyedUnarmed: { shipId: number; shipName: string }[] = [];
  const armedOwnerId = armedFleet[0]?.owner_id ?? 0;
  const armedXeno = xenoFriendliness[armedOwnerId] ?? 1.0;

  for (const ship of unarmedFleet) {
    // Planetary defense installations are automated — they can never
    // surrender or be captured.  They are always destroyed.
    if (ship.id < 0) {
      destroyedUnarmed.push({ shipId: ship.id, shipName: ship.name });
      continue;
    }
    const baseChance = surrenderChances[ship.owner_id] ?? 0.2;
    const effectiveChance = Math.min(1, baseChance * armedXeno);
    if (rng() < effectiveChance) {
      const captured = { ...ship, owner_id: armedOwnerId };
      surrendered.push(captured);
      surrenderLog.push({ shipId: ship.id, shipName: ship.name, newOwnerId: armedOwnerId });
    } else {
      destroyedUnarmed.push({ shipId: ship.id, shipName: ship.name });
    }
  }

  const unarmedOwnerId = unarmedFleet[0]?.owner_id ?? 0;

  // Armed fleet survives intact; unarmed side: only surrendered ships remain (now re-owned)
  const armedSurvivors = armedFleet.map((s) => ({
    shipId: s.id, shipName: s.name, hp: s.hp, maxHp: s.max_hp,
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
    surrenderedShips: surrenderLog,
    destroyedUnarmedShips: destroyedUnarmed.length > 0 ? destroyedUnarmed : undefined,
  };

  return { battle, capturedShips: surrendered };
}

/**
 * Merge surrenderedShips into the last battle for the same star, or push
 * a new battle entry if no matching battle exists. This prevents separate
 * battle reports for combat + surrender at the same engagement.
 */
function mergeOrPushBattle(battles: BattleResult[], battle: BattleResult): void {
  if (battles.length > 0 && battles[battles.length - 1].star_id === battle.star_id) {
    const last = battles[battles.length - 1];
    const mergedSurrendered = [...(last.surrenderedShips ?? []), ...(battle.surrenderedShips ?? [])];
    last.surrenderedShips = mergedSurrendered.length > 0 ? mergedSurrendered : undefined;
    const mergedDestroyed = [...(last.destroyedUnarmedShips ?? []), ...(battle.destroyedUnarmedShips ?? [])];
    last.destroyedUnarmedShips = mergedDestroyed.length > 0 ? mergedDestroyed : undefined;
  } else {
    battles.push(battle);
  }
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
 * Post-combat pass: for any owner whose surviving fleet is purely unarmed,
 * resolve surrender against any still-armed opponent.
 */
function survivorPass(
  survivors: Map<number, Ship[]>,
  ownerIds: number[],
  componentConfigs: ShipComponent[],
  surrenderChances: Record<number, number>,
  xenoFriendliness: Record<number, number>,
  rng: () => number,
  armedShipsExisted: boolean,
): void {
  const unarmedOwners = new Set(
    ownerIds.filter((oid) => {
      const fleet = survivors.get(oid) ?? [];
      return fleet.length > 0 && !isFleetArmed(fleet, componentConfigs);
    }),
  );
  const armedExists = ownerIds.some((oid) => {
    const fleet = survivors.get(oid) ?? [];
    return fleet.length > 0 && isFleetArmed(fleet, componentConfigs);
  });
  if (!armedExists && !armedShipsExisted) return;

  for (const uid of unarmedOwners) {
    if (!armedExists) {
      survivors.set(uid, []);
      continue;
    }

    const fleet = survivors.get(uid) ?? [];
    for (let j = 0; j < ownerIds.length; j++) {
      if (ownerIds[j] === uid) continue;
      const opp = survivors.get(ownerIds[j]) ?? [];
      if (opp.length === 0 || !isFleetArmed(opp, componentConfigs)) continue;

      const { capturedShips } = resolveSurrenderEncounter(
        opp, fleet, false, surrenderChances, xenoFriendliness, '', null, rng,
      );
      survivors.set(ownerIds[j], [...opp, ...capturedShips]);
      survivors.set(uid, []);
      break;
    }
  }
}

/** Post-combat pass for detailed combat that also logs battles. */
/**
 * Post-combat pass across ALL owners: if any owner has purely unarmed
 * survivors, and NO other owner has armed survivors, those unarmed ships
 * are destroyed. This handles the mutual-destruction case where all armed
 * escorts are killed.
 *
 * If there IS an armed opponent, resolve surrender.
 */
function survivorPassDetailed(
  survivors: Map<number, Ship[]>,
  ownerIds: number[],
  componentConfigs: ShipComponent[],
  surrenderChances: Record<number, number>,
  xenoFriendliness: Record<number, number>,
  starName: string,
  starId: number,
  rng: () => number,
  battles: BattleResult[],
  combatHappened: boolean,
): void {
  if (!combatHappened) return;
  const unarmedOwners = new Set(
    ownerIds.filter((oid) => {
      const fleet = survivors.get(oid) ?? [];
      return fleet.length > 0 && !isFleetArmed(fleet, componentConfigs);
    }),
  );
  const armedExists = ownerIds.some((oid) => {
    const fleet = survivors.get(oid) ?? [];
    return fleet.length > 0 && isFleetArmed(fleet, componentConfigs);
  });

  for (const uid of unarmedOwners) {
    if (!armedExists) {
      survivors.set(uid, []);
      continue;
    }

    for (let j = 0; j < ownerIds.length; j++) {
      if (ownerIds[j] === uid) continue;
      const opp = survivors.get(ownerIds[j]) ?? [];
      if (opp.length === 0 || !isFleetArmed(opp, componentConfigs)) continue;

      const { battle, capturedShips } = resolveSurrenderEncounter(
        opp, survivors.get(uid) ?? [], false, surrenderChances, xenoFriendliness, starName, starId, rng,
      );
      mergeOrPushBattle(battles, battle);
      survivors.set(ownerIds[j], [...opp, ...capturedShips]);
      survivors.set(uid, []);
      break;
    }
  }
}

/**
 * Resolve surrender for ships whose owner has no armed presence in the
 * star system. Used as a post-combat cleanup for orphaned troop transports
 * at planet orbits.
 *
 * @param orphanShips     Unarmed ships to resolve (e.g., troop transports at planet orbit).
 * @param armedOpponents   Armed ships belonging to the winning player(s) in the star system.
 * @param componentConfigs  Ship component definitions.
 * @param surrenderChances  Map of owner_id → base surrender probability.
 * @param xenoFriendliness  Map of owner_id → xeno_friendliness multiplier.
 * @param starName          Human-readable star name for BattleResult.
 * @param starId            Star system id.
 * @param rng               Optional RNG for testing.
 * @returns Array of BattleResult (surrender battles) and updated survivors (ships that remain).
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
): { battles: BattleResult[]; survivors: Ship[] } {
  if (orphanShips.length === 0) return { battles: [], survivors: [] };
  if (armedOpponents.length === 0) return { battles: [], survivors: [] }; // destroyed - no survivors

  const batches = new Map<number, Ship[]>();
  for (const ship of orphanShips) {
    const list = batches.get(ship.owner_id) ?? [];
    list.push(ship);
    batches.set(ship.owner_id, list);
  }

  const battles: BattleResult[] = [];
  const survivors: Ship[] = [];

  for (const [orphanOwnerId, orphanFleet] of batches) {
    // Find armed opponent(s)
    for (const oppShip of armedOpponents) {
      if (oppShip.owner_id === orphanOwnerId) continue;
      const armedFleet = armedOpponents.filter((s) => s.owner_id === oppShip.owner_id);
      if (armedFleet.length === 0) continue;

      const { battle, capturedShips } = resolveSurrenderEncounter(
        armedFleet, orphanFleet, false, surrenderChances, xenoFriendliness, starName, starId, rng,
      );
      battles.push(battle);
      survivors.push(...capturedShips);
      break;
    }
  }

  return { battles, survivors };
}

/**
 * Group ships at a location by owner and resolve all pairwise combats.
 * Returns surviving ships.
 *
 * - Unarmed vs unarmed: no combat; all ships survive.
 * - Armed vs unarmed: unarmed ships may surrender (switching ownership) or be
 *   destroyed. `surrenderChances` maps owner_id → base probability, multiplied
 *   by the armed fleet owner's `xenoFriendliness` (default 1.0, capped at 1.0).
 * - Armed vs armed: standard combat rounds.
 *
 * @param ships             All ships at a given location.
 * @param componentConfigs  Ship component definitions.
 * @param surrenderChances  Map of owner_id → base surrender probability.
 * @param xenoFriendliness  Map of owner_id → xeno_friendliness multiplier.
 * @param rng               Optional RNG for testing.
 */
export function resolveLocationCombat(
  ships: Ship[],
  componentConfigs: ShipComponent[],
  surrenderChances: Record<number, number> = {},
  xenoFriendliness: Record<number, number> = {},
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
  let combatHappened = false;

  for (let i = 0; i < ownerIds.length; i++) {
    for (let j = i + 1; j < ownerIds.length; j++) {
      const atkId = ownerIds[i];
      const defId = ownerIds[j];

      const atkFleet = survivors.get(atkId) ?? [];
      const defFleet = survivors.get(defId) ?? [];

      if (atkFleet.length === 0 || defFleet.length === 0) continue;

      const atkArmed = isFleetArmed(atkFleet, componentConfigs);
      const defArmed = isFleetArmed(defFleet, componentConfigs);

      if (!atkArmed && !defArmed) {
        // Neither side can fight — no combat
        continue;
      } else if (atkArmed && !defArmed) {
        // Armed attackers vs unarmed defenders: surrender roll
        combatHappened = true;
        const { capturedShips } = resolveSurrenderEncounter(
          atkFleet, defFleet, true, surrenderChances, xenoFriendliness, '', null, rng,
        );
        // Captured ships join attacker fleet; unarmed fleet is cleared
        survivors.set(atkId, [...atkFleet, ...capturedShips]);
        survivors.set(defId, []);
      } else if (!atkArmed && defArmed) {
        // Unarmed attackers vs armed defenders: surrender roll
        combatHappened = true;
        const { capturedShips } = resolveSurrenderEncounter(
          defFleet, atkFleet, false, surrenderChances, xenoFriendliness, '', null, rng,
        );
        survivors.set(defId, [...defFleet, ...capturedShips]);
        survivors.set(atkId, []);
      } else {
        // Both armed: standard combat
        combatHappened = true;
        const result = resolveCombat(atkFleet, defFleet, componentConfigs, rng);
        survivors.set(atkId, result.attackerSurvivors);
        survivors.set(defId, result.defenderSurvivors);
      }
    }
  }

  // After pairwise combat, resolve remaining unarmed survivors against
  // any still-armed opponent — their armed escorts may have been killed in
  // earlier pairs, so they get a small surrender chance.
  survivorPass(survivors, ownerIds, componentConfigs, surrenderChances, xenoFriendliness, rng, combatHappened);

  return [...survivors.values()].flat();
}

/**
 * Group ships at a location by owner, resolve all pairwise combats, and
 * return both survivors and detailed battle logs.
 *
 * - Unarmed vs unarmed: no combat; ships survive, no battle logged.
 * - Armed vs unarmed: surrender rolls; captured ships change ownership.
 * - Armed vs armed: standard combat rounds.
 *
 * @param ships             All ships at a given location.
 * @param componentConfigs  Ship component definitions.
 * @param starName          Human-readable star name for display.
 * @param starId            Star system id.
 * @param surrenderChances  Map of owner_id → base surrender probability (default 0.2).
 * @param xenoFriendliness  Map of owner_id → xeno_friendliness multiplier (default 1.0).
 * @param rng               Optional RNG for testing.
 * @returns Surviving ships and array of BattleResult for each engagement.
 */
export function resolveLocationCombatDetailed(
  ships: Ship[],
  componentConfigs: ShipComponent[],
  starName: string,
  starId: number,
  surrenderChances: Record<number, number> = {},
  xenoFriendliness: Record<number, number> = {},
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
  let combatHappened = false;

  for (let i = 0; i < ownerIds.length; i++) {
    for (let j = i + 1; j < ownerIds.length; j++) {
      const atkFleet = survivors.get(ownerIds[i]) ?? [];
      const defFleet = survivors.get(ownerIds[j]) ?? [];

      if (atkFleet.length === 0 || defFleet.length === 0) continue;

      const atkArmed = isFleetArmed(atkFleet, componentConfigs);
      const defArmed = isFleetArmed(defFleet, componentConfigs);

      if (!atkArmed && !defArmed) {
        // Neither side can fight — skip, no battle logged
        continue;
      } else if (atkArmed && !defArmed) {
        // Armed attackers vs unarmed defenders
        combatHappened = true;
        const { battle, capturedShips } = resolveSurrenderEncounter(
          atkFleet, defFleet, true, surrenderChances, xenoFriendliness, starName, starId, rng,
        );
        mergeOrPushBattle(battles, battle);
        survivors.set(ownerIds[i], [...atkFleet, ...capturedShips]);
        survivors.set(ownerIds[j], []);
      } else if (!atkArmed && defArmed) {
        // Unarmed attackers vs armed defenders
        combatHappened = true;
        const { battle, capturedShips } = resolveSurrenderEncounter(
          defFleet, atkFleet, false, surrenderChances, xenoFriendliness, starName, starId, rng,
        );
        mergeOrPushBattle(battles, battle);
        survivors.set(ownerIds[j], [...defFleet, ...capturedShips]);
        survivors.set(ownerIds[i], []);
      } else {
        // Both armed: standard combat
        combatHappened = true;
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
  }

  // After pairwise combat, resolve remaining unarmed survivors against
  // any still-armed opponent — their armed escorts may have been killed in
  // earlier pairs, so they get a small surrender chance.
  const allBattles = battles;
  survivorPassDetailed(survivors, ownerIds, componentConfigs, surrenderChances, xenoFriendliness, starName, starId, rng, allBattles, combatHappened);

  return {
    survivors: [...survivors.values()].flat(),
    battles: allBattles,
  };
}

/** Planet with defense value at a star, for space combat participation. */
interface PlanetDefenseInfo {
  planetId: number;
  planetName: string;
  ownerId: number;
  defense: number;
}

/** Returns mapping of planetId -> remaining defense after combat. */
export type DefenseRemaining = Record<number, number>;

/**
 * Resolve location combat including planetary defense ships.
 *
 * For each planet at the star with defense > 0 whose owner has ships
 * present, a synthetic defense ship (battleship-equivalent scaled by
 * defense value) is injected into the combat as part of the owner's
 * fleet.  Surviving defense ships are mapped back to planet defense
 * values proportionally.  Destroyed defense ships result in 0 defense.
 *
 * @param ships              Real ships at the location.
 * @param componentConfigs   Ship component definitions.
 * @param hullConfigs        Hull size definitions (to compute battleship stats).
 * @param starName           Human-readable star name.
 * @param starId             Star system id.
 * @param planetDefenses     Planets with defense > 0 that should participate.
 * @param surrenderChances   Map of owner_id → base surrender probability.
 * @param xenoFriendliness   Map of owner_id → xeno_friendliness multiplier.
 * @param rng                Optional RNG for testing.
 * @returns Real surviving ships, battles, and remaining defense per planet.
 */
export function resolveLocationCombatWithDefense(
  ships: Ship[],
  componentConfigs: ShipComponent[],
  hullConfigs: ShipHullSize[],
  starName: string,
  starId: number,
  planetDefenses: PlanetDefenseInfo[],
  surrenderChances: Record<number, number> = {},
  xenoFriendliness: Record<number, number> = {},
  rng: () => number = Math.random,
): { survivors: Ship[]; battles: BattleResult[]; defenseRemaining: DefenseRemaining } {
  const bsStats = computeBattleshipStats(hullConfigs, componentConfigs);

  // Create defense ships for any planet with defense > 0, even if the owner
  // has no ships at the star — defense installations can fight independently.
  const defenseShips: DefenseShip[] = [];
  for (const pd of planetDefenses) {
    if (pd.defense <= 0) continue;
    const ds = createDefenseShip(pd.planetId, pd.planetName, pd.ownerId, pd.defense, starId, bsStats);
    defenseShips.push(ds);
  }

  if (defenseShips.length === 0) {
    // No defense ships needed — use regular combat
    const result = resolveLocationCombatDetailed(
      ships, componentConfigs, starName, starId, surrenderChances, xenoFriendliness, rng,
    );
    return {
      survivors: result.survivors,
      battles: result.battles,
      defenseRemaining: Object.fromEntries(planetDefenses.map((p) => [p.planetId, p.defense])),
    };
  }

  // Inject defense ships into combat alongside real ships
  const allShips = [...ships, ...defenseShips];
  const result = resolveLocationCombatDetailed(
    allShips, componentConfigs, starName, starId, surrenderChances, xenoFriendliness, rng,
  );

  // Separate real ships from defense ships in survivors
  const realSurvivors: Ship[] = [];
  const defenseRemaining: DefenseRemaining = {};
  const originalDefense = new Map(planetDefenses.map((p) => [p.planetId, p.defense]));

  for (const p of planetDefenses) {
    defenseRemaining[p.planetId] = p.defense; // default: unchanged
  }

  // Collect survivor defense ship planetIds
  const survivingDefensePlanetIds = new Set<number>();
  for (const ship of result.survivors) {
    if (isDefenseShip(ship)) {
      const planetId = ship._defensePlanetId;
      const originalHp = ship._defenseOriginalHp;
      survivingDefensePlanetIds.add(planetId);
      if (ship.hp <= 0) {
        defenseRemaining[planetId] = 0;
      } else if (originalHp > 0) {
        const ratio = ship.hp / originalHp;
        defenseRemaining[planetId] = Math.round(ratio * originalDefense.get(planetId)! * 1000) / 1000;
      }
    } else {
      realSurvivors.push(ship as Ship);
    }
  }

  // Defense ships not in survivors are destroyed
  for (const p of planetDefenses) {
    if (!survivingDefensePlanetIds.has(p.planetId)) {
      defenseRemaining[p.planetId] = 0;
    }
  }

  return {
    survivors: realSurvivors,
    battles: result.battles,
    defenseRemaining,
  };
}
