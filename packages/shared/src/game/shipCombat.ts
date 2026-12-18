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

import type {
  Ship,
  CombatResult,
  CombatRound,
  BattleResult,
  BattleRoundLog,
  ComponentEffects,
} from '../types/ship.js';
import type { ShipComponent, ShipHullSize } from '../types/ship.js';
import {
  computeShipAttack,
  computeShipShield,
  buildComponentMap,
} from '../config/shipComponents.js';

const MAX_ROUNDS = 20;

/**
 * Extended Ship type for synthetic planetary defense ships.
 */
interface DefenseShip extends Ship {
  _defensePlanetId: number;
  _defenseScaledAttack: number;
  _defenseScaledShield: number;
  _defenseOriginalHp: number;
}

/**
 * Battleship hull used as the reference for planetary defense synthetic ship
 * stats.  Matches the default 'Battleship' design from schema.
 */
const BATTLESHIP_HULL = 'huge';

/** Number of weapon slots in the battleship reference design (8 × weapon). */
const BATTLESHIP_WEAPON_SLOTS = 8;

/** Number of armor slots in the battleship reference design (4 × armor). */
const BATTLESHIP_ARMOR_SLOTS = 4;

/** Reference number of shield components for planetary defense stats. */
const BATTLESHIP_SHIELD_SLOTS = 4;

/** Default fallback weapon when no weapons are unlocked. */
const FALLBACK_WEAPON = 'weapon_laser';

/** Default fallback armor. */
const FALLBACK_ARMOR = 'armor_plating';

/**
 * Find the best weapon component available to a player given their researched
 * tech names.  Scans all components whose name starts with "weapon_" and whose
 * tech_name (if any) is among the researched tech names.  Returns the one with
 * the highest `effects.attack`. Defaults to `weapon_laser` if none qualify.
 */
export function getBestWeaponComponent(
  componentConfigs: ShipComponent[],
  researchedTechNames: string[]
): ShipComponent {
  const compMap = buildComponentMap(componentConfigs);
  let best: ShipComponent | undefined;
  let bestAttack = 0;

  for (const comp of componentConfigs) {
    if (!comp.name.startsWith('weapon_')) continue;

    // Check if the weapon's tech requirement is met
    if (comp.tech_name != null && !researchedTechNames.includes(comp.tech_name)) {
      continue;
    }

    const atk = (comp.effects as ComponentEffects)?.attack ?? 0;
    if (atk > bestAttack) {
      best = comp;
      bestAttack = atk;
    }
  }

  // Fall back to weapon_laser if nothing found (shouldn't happen in normal play)
  if (!best) {
    best = compMap.get(FALLBACK_WEAPON);
  }

  return best!;
}

/**
 * Find the best armor component available to a player given their researched
 * tech names. Scans all components whose name starts with "armor_" and whose
 * tech_name (if any) is among the researched tech names. Returns the one with
 * the highest `effects.hp_bonus`, falling back to `armor_plating`.
 */
export function getBestArmorComponent(
  componentConfigs: ShipComponent[],
  researchedTechNames: string[]
): ShipComponent | undefined {
  const compMap = buildComponentMap(componentConfigs);
  let best: ShipComponent | undefined;
  let bestHp = 0;

  for (const comp of componentConfigs) {
    if (!comp.name.startsWith('armor_')) continue;
    if (comp.tech_name != null && !researchedTechNames.includes(comp.tech_name)) {
      continue;
    }

    const hpBonus = (comp.effects as ComponentEffects)?.hp_bonus ?? 0;
    if (hpBonus > bestHp) {
      best = comp;
      bestHp = hpBonus;
    }
  }

  if (!best) {
    best = compMap.get(FALLBACK_ARMOR);
  }

  return best;
}

/**
 * Find the best shield component available to a player given their researched
 * tech names. Scans all components whose name starts with "shield_" and whose
 * tech_name (if any) is among the researched tech names. Returns the one with
 * the highest `effects.shield`, or undefined if none are available.
 */
export function getBestShieldComponent(
  componentConfigs: ShipComponent[],
  researchedTechNames: string[]
): ShipComponent | undefined {
  let best: ShipComponent | undefined;
  let bestShield = 0;

  for (const comp of componentConfigs) {
    if (!comp.name.startsWith('shield_')) continue;
    if (comp.tech_name != null && !researchedTechNames.includes(comp.tech_name)) {
      continue;
    }

    const shield = (comp.effects as ComponentEffects)?.shield ?? 0;
    if (shield > bestShield) {
      best = comp;
      bestShield = shield;
    }
  }

  return best;
}

/**
 * Compute per-unit stats for planetary defense. Uses the battleship hull as
 * reference but picks the best weapon, armor, and shield the player has
 * unlocked via their defense techs. Returns `{ hp, attack, shield }` for one
 * unit of defense.
 */
export function computeDefenseStats(
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
  researchedTechNames: string[]
): { hp: number; attack: number; shield: number } {
  const hull = hullConfigs.find((h) => h.name === BATTLESHIP_HULL);
  if (!hull) return { hp: 220, attack: 16, shield: 0 };

  const bestWeapon = getBestWeaponComponent(componentConfigs, researchedTechNames);
  const armorComp = getBestArmorComponent(componentConfigs, researchedTechNames);
  const shieldComp = getBestShieldComponent(componentConfigs, researchedTechNames);

  const attack =
    BATTLESHIP_WEAPON_SLOTS * ((bestWeapon?.effects as ComponentEffects | undefined)?.attack ?? 0);
  const hp =
    hull.base_hp +
    BATTLESHIP_ARMOR_SLOTS * ((armorComp?.effects as ComponentEffects | undefined)?.hp_bonus ?? 0);
  const shield =
    BATTLESHIP_SHIELD_SLOTS * ((shieldComp?.effects as ComponentEffects | undefined)?.shield ?? 0);
  return { hp, attack, shield };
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
  battleshipStats: { hp: number; attack: number; shield: number },
  isStandDown: boolean
): DefenseShip {
  const hp = Math.round(defense * battleshipStats.hp * 100) / 100;
  const scaledAttack = Math.round(defense * battleshipStats.attack * 100) / 100;
  const scaledShield = Math.round(defense * battleshipStats.shield * 100) / 100;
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
    is_stand_down: isStandDown,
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
    _defenseScaledShield: scaledShield,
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

/**
 * Returns true if the fleet has at least one armed ship that is NOT on stand-down.
 * Stand-down ships do not initiate combat. Synthetic defense ships are not
 * subject to stand-down.
 */
function isFleetAggressive(
  fleet: (Ship | DefenseShip)[],
  componentConfigs: ShipComponent[]
): boolean {
  return fleet.some((s) => {
    if (isDefenseShip(s)) return s._defenseScaledAttack > 0 && !s.is_stand_down;
    return (
      !(s as Ship).is_stand_down &&
      computeShipAttack(s.design?.components ?? [], componentConfigs) > 0
    );
  });
}

function resolveRound(
  attackers: (Ship | DefenseShip)[],
  defenders: (Ship | DefenseShip)[],
  rng: () => number,
  componentConfigs: ShipComponent[]
): { attackers: (Ship | DefenseShip)[]; defenders: (Ship | DefenseShip)[]; round: CombatRound } {
  const getAttack = (s: Ship | DefenseShip): number => {
    if (isDefenseShip(s)) return s._defenseScaledAttack;
    return computeShipAttack(s.design?.components ?? [], componentConfigs);
  };

  const getShield = (s: Ship | DefenseShip): number => {
    if (isDefenseShip(s)) return s._defenseScaledShield;
    return computeShipShield(s.design?.components ?? [], componentConfigs);
  };

  const attackerPower = attackers.reduce((sum, s) => {
    return sum + getAttack(s) * (0.5 + rng());
  }, 0);

  const defenderPower = defenders.reduce((sum, s) => {
    return sum + getAttack(s) * (0.5 + rng());
  }, 0);

  const applyDamage = (
    fleet: (Ship | DefenseShip)[],
    totalDamage: number
  ): (Ship | DefenseShip)[] => {
    if (fleet.length === 0 || totalDamage <= 0) return fleet;
    const dmgPerShip = totalDamage / fleet.length;
    return fleet.map((s) => {
      const shield = getShield(s);
      const hpLoss = Math.max(0, Math.floor(dmgPerShip) - shield);
      return { ...s, hp: Math.max(0, s.hp - hpLoss) };
    });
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
 */
function resolveSurrenderEncounter(
  armedFleet: Ship[],
  unarmedFleet: Ship[],
  armedIsAttacker: boolean,
  surrenderChances: Record<number, number>,
  xenoFriendliness: Record<number, number>,
  starName: string,
  starId: number | null,
  rng: () => number
): { battle: BattleResult; capturedShips: Ship[] } {
  const surrendered: Ship[] = [];
  const surrenderLog: { shipId: number; shipName: string; newOwnerId: number }[] = [];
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
      surrenderLog.push({ shipId: ship.id, shipName: ship.name, newOwnerId: armedOwnerId });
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
    isClearAttack: true,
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

// ─── Unified combat loop ─────────────────────────────────────────────────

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
 * Core combat round loop shared by both simplified and detailed modes.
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

/**
 * Resolve combat between two fleets (simplified -- ship survivors).
 */
export function resolveCombat(
  attackers: Ship[],
  defenders: Ship[],
  componentConfigs: ShipComponent[],
  rng: () => number = Math.random
): CombatResult {
  const loop = runCombatLoop(attackers, defenders, componentConfigs, rng);
  return {
    attackerSurvivors: loop.attackerSurvivors,
    defenderSurvivors: loop.defenderSurvivors,
    rounds: loop.rounds,
    attackerRetreated: loop.attackerRetreated,
    defenderRetreated: loop.defenderRetreated,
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

// ─── Unified survivor pass ───────────────────────────────────────────────

/** Shared iteration logic for post-combat surrender resolution. */
function runSurvivorPassCore(
  survivors: Map<number, Ship[]>,
  ownerIds: number[],
  componentConfigs: ShipComponent[],
  surrenderChances: Record<number, number>,
  xenoFriendliness: Record<number, number>,
  starName: string,
  starId: number | null,
  rng: () => number,
  combatHappened: boolean,
  logBattles: boolean,
  battles: BattleResult[]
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

  if (!combatHappened) {
    if (logBattles) return;
    if (!armedExists) return;
  }

  for (const uid of unarmedOwners) {
    if (!armedExists) {
      if (!combatHappened) break;
      survivors.set(uid, []);
      continue;
    }

    for (let j = 0; j < ownerIds.length; j++) {
      if (ownerIds[j] === uid) continue;
      const opp = survivors.get(ownerIds[j]) ?? [];
      if (opp.length === 0 || !isFleetArmed(opp, componentConfigs)) continue;

      const { battle, capturedShips } = resolveSurrenderEncounter(
        opp,
        survivors.get(uid) ?? [],
        false,
        surrenderChances,
        xenoFriendliness,
        starName,
        starId,
        rng
      );

      if (logBattles) {
        mergeOrPushBattle(battles, battle);
      }
      survivors.set(ownerIds[j], [...opp, ...capturedShips]);
      survivors.set(uid, []);
      break;
    }
  }
}

// ─── Unified location combat ─────────────────────────────────────────────

interface LocationCombatOpts {
  componentConfigs: ShipComponent[];
  surrenderChances: Record<number, number>;
  xenoFriendliness: Record<number, number>;
  rng: () => number;
  /** When true, produce battle logs; when false, only ship survivors. */
  detailed: boolean;
  starName: string;
  starId: number | null;
  /** For resolveCombatDetailed only. */
  interceptingPlayerId?: number | null;
}

/**
 * Group ships by owner and resolve all pairwise combats.
 * Returns surviving ships.
 */
export function resolveLocationCombat(
  ships: Ship[],
  componentConfigs: ShipComponent[],
  surrenderChances: Record<number, number> = {},
  xenoFriendliness: Record<number, number> = {},
  rng: () => number = Math.random
): Ship[] {
  return resolveLocationCombatCore(ships, {
    componentConfigs,
    surrenderChances,
    xenoFriendliness,
    rng,
    detailed: false,
    starName: '',
    starId: null,
  });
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
  rng: () => number = Math.random
): { survivors: Ship[]; battles: BattleResult[] } {
  const opts: LocationCombatOpts = {
    componentConfigs,
    surrenderChances,
    xenoFriendliness,
    rng,
    detailed: true,
    starName,
    starId,
  };
  const survivors = resolveLocationCombatCore(ships, opts);
  const battles: BattleResult[] = (opts as any)._battles ?? [];
  return { survivors, battles };
}

function resolveLocationCombatCore(ships: Ship[], opts: LocationCombatOpts): Ship[] {
  const { componentConfigs, surrenderChances, xenoFriendliness, rng, detailed, starName, starId } =
    opts;

  const byOwner = new Map<number, Ship[]>();
  for (const ship of ships) {
    const fleet = byOwner.get(ship.owner_id) ?? [];
    fleet.push(ship);
    byOwner.set(ship.owner_id, fleet);
  }

  const ownerIds = [...byOwner.keys()];
  if (ownerIds.length <= 1) return ships;

  const survivors = new Map(byOwner);
  const battles: BattleResult[] = [];
  let combatHappened = false;

  if (detailed) (opts as any)._battles = battles;

  for (let i = 0; i < ownerIds.length; i++) {
    for (let j = i + 1; j < ownerIds.length; j++) {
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
        // If j has stand-down armed ships they defend in regular combat
        combatHappened = true;
        if (defArmed) {
          // j has stand-down armed ships that will fight back defensively
          if (detailed) {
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
            const atkSurvivorMap = new Map(battle.attackerSurvivors.map((s) => [s.shipId, s]));
            const defSurvivorMap = new Map(battle.defenderSurvivors.map((s) => [s.shipId, s]));
            survivors.set(
              ownerIds[i],
              atkFleet
                .filter((s) => atkSurvivorMap.has(s.id))
                .map((s) => ({ ...s, hp: atkSurvivorMap.get(s.id)!.hp }))
            );
            survivors.set(
              ownerIds[j],
              defFleet
                .filter((s) => defSurvivorMap.has(s.id))
                .map((s) => ({ ...s, hp: defSurvivorMap.get(s.id)!.hp }))
            );
          } else {
            const result = resolveCombat(atkFleet, defFleet, componentConfigs, rng);
            survivors.set(ownerIds[i], result.attackerSurvivors);
            survivors.set(ownerIds[j], result.defenderSurvivors);
          }
        } else {
          const { battle, capturedShips } = resolveSurrenderEncounter(
            atkFleet,
            defFleet,
            true,
            surrenderChances,
            xenoFriendliness,
            starName,
            starId,
            rng
          );
          if (detailed) mergeOrPushBattle(battles, battle);
          survivors.set(ownerIds[i], [...atkFleet, ...capturedShips]);
          survivors.set(ownerIds[j], []);
        }
      } else if (!atkAggressive && defAggressive) {
        // j has aggressive armed ships, i has only stand-down or unarmed
        combatHappened = true;
        if (atkArmed) {
          // i has stand-down armed ships that will fight back defensively
          if (detailed) {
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
            const atkSurvivorMap = new Map(battle.attackerSurvivors.map((s) => [s.shipId, s]));
            const defSurvivorMap = new Map(battle.defenderSurvivors.map((s) => [s.shipId, s]));
            survivors.set(
              ownerIds[j],
              defFleet
                .filter((s) => atkSurvivorMap.has(s.id))
                .map((s) => ({ ...s, hp: atkSurvivorMap.get(s.id)!.hp }))
            );
            survivors.set(
              ownerIds[i],
              atkFleet
                .filter((s) => defSurvivorMap.has(s.id))
                .map((s) => ({ ...s, hp: defSurvivorMap.get(s.id)!.hp }))
            );
          } else {
            const result = resolveCombat(defFleet, atkFleet, componentConfigs, rng);
            survivors.set(ownerIds[j], result.attackerSurvivors);
            survivors.set(ownerIds[i], result.defenderSurvivors);
          }
        } else {
          const { battle, capturedShips } = resolveSurrenderEncounter(
            defFleet,
            atkFleet,
            false,
            surrenderChances,
            xenoFriendliness,
            starName,
            starId,
            rng
          );
          if (detailed) mergeOrPushBattle(battles, battle);
          survivors.set(ownerIds[j], [...defFleet, ...capturedShips]);
          survivors.set(ownerIds[i], []);
        }
      } else {
        // both sides have aggressive ships
        combatHappened = true;
        if (detailed) {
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

          const atkSurvivorMap = new Map(battle.attackerSurvivors.map((s) => [s.shipId, s]));
          const defSurvivorMap = new Map(battle.defenderSurvivors.map((s) => [s.shipId, s]));

          survivors.set(
            ownerIds[i],
            atkFleet
              .filter((s) => atkSurvivorMap.has(s.id))
              .map((s) => ({
                ...s,
                hp: atkSurvivorMap.get(s.id)!.hp,
              }))
          );
          survivors.set(
            ownerIds[j],
            defFleet
              .filter((s) => defSurvivorMap.has(s.id))
              .map((s) => ({
                ...s,
                hp: defSurvivorMap.get(s.id)!.hp,
              }))
          );
        } else {
          const result = resolveCombat(atkFleet, defFleet, componentConfigs, rng);
          survivors.set(ownerIds[i], result.attackerSurvivors);
          survivors.set(ownerIds[j], result.defenderSurvivors);
        }
      }
    }
  }

  runSurvivorPassCore(
    survivors,
    ownerIds,
    componentConfigs,
    surrenderChances,
    xenoFriendliness,
    starName,
    starId,
    rng,
    combatHappened,
    detailed,
    battles
  );

  return [...survivors.values()].flat();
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
  rng: () => number = Math.random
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
        rng
      );
      battles.push(battle);
      survivors.push(...capturedShips);
      break;
    }
  }

  return { battles, survivors };
}

// ─── Planetary defense ───────────────────────────────────────────────────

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
 * @param playerTechNames  Mapping from player ID to researched tech names.
 *                       Used to determine each player's best weapon for PD
 *                       stats.  Players not present get the fallback laser.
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
  playerTechNames: Map<number, string[]> = new Map(),
  standDownOwners: Set<number> = new Set()
): { survivors: Ship[]; battles: BattleResult[]; defenseRemaining: DefenseRemaining } {
  // Pre-compute defense stats per owner so planets sharing an owner reuse the same stats
  const statsCache = new Map<number, { hp: number; attack: number; shield: number }>();
  const getStatsForOwner = (ownerId: number) => {
    let stats = statsCache.get(ownerId);
    if (!stats) {
      const techNames = playerTechNames.get(ownerId) ?? [];
      stats = computeDefenseStats(hullConfigs, componentConfigs, techNames);
      statsCache.set(ownerId, stats);
    }
    return stats;
  };

  const defenseShips: DefenseShip[] = [];
  for (const pd of planetDefenses) {
    if (pd.defense <= 0) continue;
    const stats = getStatsForOwner(pd.ownerId);
    const ds = createDefenseShip(
      pd.planetId,
      pd.planetName,
      pd.ownerId,
      pd.defense,
      starId,
      stats,
      standDownOwners.has(pd.ownerId)
    );
    defenseShips.push(ds);
  }

  if (defenseShips.length === 0) {
    const result = resolveLocationCombatDetailed(
      ships,
      componentConfigs,
      starName,
      starId,
      surrenderChances,
      xenoFriendliness,
      rng
    );
    return {
      survivors: result.survivors,
      battles: result.battles,
      defenseRemaining: Object.fromEntries(planetDefenses.map((p) => [p.planetId, p.defense])),
    };
  }

  const allShips = [...ships, ...defenseShips];
  const result = resolveLocationCombatDetailed(
    allShips,
    componentConfigs,
    starName,
    starId,
    surrenderChances,
    xenoFriendliness,
    rng
  );

  const realSurvivors: Ship[] = [];
  const defenseRemaining: DefenseRemaining = {};
  const originalDefense = new Map(planetDefenses.map((p) => [p.planetId, p.defense]));

  for (const p of planetDefenses) {
    defenseRemaining[p.planetId] = p.defense;
  }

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
        defenseRemaining[planetId] =
          Math.round(ratio * originalDefense.get(planetId)! * 1000) / 1000;
      }
    } else {
      realSurvivors.push(ship as Ship);
    }
  }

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
