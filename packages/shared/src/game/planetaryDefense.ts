/**
 * Planetary defense participation in space combat.
 *
 * Planets with defense installations create synthetic defense ships scaled from
 * a reference battleship design using the best components unlocked by the owner.
 */

import type {
  Ship,
  ShipComponent,
  ShipHullSize,
  ComponentEffects,
  BattleResult,
} from '../types/ship.js';
import { buildComponentMap } from '../config/shipComponents.js';
import { resolveLocationCombatDetailed } from './shipCombat.js';

/** Reference design/fallback values matching the schema default Battleship design. */
const PLANETARY_DEFENSE_REFERENCE = {
  hull: 'huge',
  weaponSlots: 8,
  armorSlots: 4,
  shieldSlots: 1,
  fallbackWeapon: 'weapon_laser',
  fallbackArmor: 'armor_plating',
  fallbackHp: 220,
  fallbackAttack: 16,
  fallbackShield: 0,
} as const;

/**
 * Extended Ship type for synthetic planetary defense ships.
 */
interface DefenseShip extends Ship {
  _defensePlanetId: number;
  _defenseScaledAttack: number;
  _defenseScaledShield: number;
  _defenseShotDamage: number;
  _defenseShotCount: number;
  _defenseOriginalHp: number;
  _defenseScale: number;
}

function pickBestComponent(
  componentConfigs: ShipComponent[],
  researchedTechNames: string[],
  namePrefix: string,
  effectKey: keyof ComponentEffects,
  fallbackName?: string
): ShipComponent | undefined {
  let best: ShipComponent | undefined;
  let bestValue = 0;

  for (const comp of componentConfigs) {
    if (!comp.name.startsWith(namePrefix)) continue;
    if (comp.tech_name != null && !researchedTechNames.includes(comp.tech_name)) continue;

    const value = Number((comp.effects as ComponentEffects)?.[effectKey] ?? 0);
    if (value > bestValue) {
      best = comp;
      bestValue = value;
    }
  }

  if (!best && fallbackName) {
    best = buildComponentMap(componentConfigs).get(fallbackName);
  }

  return best;
}

/**
 * Find the best weapon component available to a player given their researched
 * tech names.
 */
export function getBestWeaponComponent(
  componentConfigs: ShipComponent[],
  researchedTechNames: string[]
): ShipComponent {
  return pickBestComponent(
    componentConfigs,
    researchedTechNames,
    'weapon_',
    'attack',
    PLANETARY_DEFENSE_REFERENCE.fallbackWeapon
  ) as ShipComponent;
}

/**
 * Find the best armor component available to a player given their researched
 * tech names.
 */
export function getBestArmorComponent(
  componentConfigs: ShipComponent[],
  researchedTechNames: string[]
): ShipComponent | undefined {
  return pickBestComponent(
    componentConfigs,
    researchedTechNames,
    'armor_',
    'hp_bonus',
    PLANETARY_DEFENSE_REFERENCE.fallbackArmor
  );
}

/**
 * Find the best shield component available to a player given their researched
 * tech names, or undefined if none are available.
 */
export function getBestShieldComponent(
  componentConfigs: ShipComponent[],
  researchedTechNames: string[]
): ShipComponent | undefined {
  return pickBestComponent(componentConfigs, researchedTechNames, 'shield_', 'shield');
}

/**
 * Compute per-unit stats for planetary defense using the reference battleship
 * hull and the best weapon, armor, and shield the player has unlocked.
 */
export function computeDefenseStats(
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
  researchedTechNames: string[]
): { hp: number; attack: number; shield: number } {
  const hull = hullConfigs.find((h) => h.name === PLANETARY_DEFENSE_REFERENCE.hull);
  if (!hull) {
    return {
      hp: PLANETARY_DEFENSE_REFERENCE.fallbackHp,
      attack: PLANETARY_DEFENSE_REFERENCE.fallbackAttack,
      shield: PLANETARY_DEFENSE_REFERENCE.fallbackShield,
    };
  }

  const bestWeapon = getBestWeaponComponent(componentConfigs, researchedTechNames);
  const armorComp = getBestArmorComponent(componentConfigs, researchedTechNames);
  const shieldComp = getBestShieldComponent(componentConfigs, researchedTechNames);

  const attack =
    PLANETARY_DEFENSE_REFERENCE.weaponSlots *
    ((bestWeapon?.effects as ComponentEffects | undefined)?.attack ?? 0);
  const hp =
    hull.base_hp +
    PLANETARY_DEFENSE_REFERENCE.armorSlots *
      ((armorComp?.effects as ComponentEffects | undefined)?.hp_bonus ?? 0);
  const shield =
    PLANETARY_DEFENSE_REFERENCE.shieldSlots *
    ((shieldComp?.effects as ComponentEffects | undefined)?.shield ?? 0);
  return { hp, attack, shield };
}

const DEFENSE_EPSILON = 1e-9;

/**
 * Split a defense value into per-unit strength scales. Each whole defense unit
 * becomes one full battleship-equivalent ship; a positive remainder becomes one
 * fractional ship scaled by that fraction.
 */
function splitDefenseScales(defense: number): number[] {
  if (defense <= 0) return [];

  let full = Math.floor(defense);
  let remainder = defense - full;
  if (remainder < DEFENSE_EPSILON) {
    remainder = 0;
  } else if (1 - remainder < DEFENSE_EPSILON) {
    full += 1;
    remainder = 0;
  }

  const scales: number[] = Array.from({ length: full }, () => 1);
  if (remainder > 0) scales.push(remainder);
  return scales;
}

/**
 * Create a synthetic "planetary defense" ship representing one defense unit
 * (or a fractional remainder) at a planet. The ship ID is negative so it can
 * be distinguished from real ships.
 */
function createDefenseShip(
  shipId: number,
  planetId: number,
  planetName: string,
  planetOwnerId: number,
  scale: number,
  starId: number,
  battleshipStats: { hp: number; attack: number; shield: number },
  isStandDown: boolean,
  name: string
): DefenseShip {
  const hp = Math.round(scale * battleshipStats.hp * 100) / 100;
  const scaledAttack = Math.round(scale * battleshipStats.attack * 100) / 100;
  const scaledShield = Math.round(scale * battleshipStats.shield * 100) / 100;
  const shotCount =
    scaledAttack > 0 ? Math.max(1, Math.round(PLANETARY_DEFENSE_REFERENCE.weaponSlots * scale)) : 0;
  const shotDamage = shotCount > 0 ? scaledAttack / shotCount : 0;
  return {
    id: shipId,
    owner_id: planetOwnerId,
    name,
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
    _defenseShotDamage: shotDamage,
    _defenseShotCount: shotCount,
    _defenseOriginalHp: hp,
    _defenseScale: scale,
  };
}

/**
 * Check if a ship is a synthetic planetary defense ship.
 */
function isDefenseShip(ship: Ship | DefenseShip): ship is DefenseShip {
  return ship.id < 0;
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
 * @param playerTechNames  Mapping from player ID to researched tech names.
 *                       Used to determine each player's best weapon for PD
 *                       stats. Players not present get the fallback laser.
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
  pdAggressiveOwners: Set<number> = new Set(),
  canFight?: (ownerA: number, ownerB: number) => boolean
): { survivors: Ship[]; battles: BattleResult[]; defenseRemaining: DefenseRemaining } {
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
  let nextDefenseShipId = -1;
  for (const pd of planetDefenses) {
    if (pd.defense <= 0) continue;
    const stats = getStatsForOwner(pd.ownerId);
    const scales = splitDefenseScales(pd.defense);
    scales.forEach((scale, index) => {
      const name =
        scales.length > 1 ? `[PD] ${pd.planetName} #${index + 1}` : `[PD] ${pd.planetName}`;
      defenseShips.push(
        createDefenseShip(
          nextDefenseShipId,
          pd.planetId,
          pd.planetName,
          pd.ownerId,
          scale,
          starId,
          stats,
          !pdAggressiveOwners.has(pd.ownerId),
          name
        )
      );
      nextDefenseShipId -= 1;
    });
  }

  if (defenseShips.length === 0) {
    const result = resolveLocationCombatDetailed(
      ships,
      componentConfigs,
      starName,
      starId,
      surrenderChances,
      xenoFriendliness,
      rng,
      hullConfigs,
      canFight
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
    rng,
    hullConfigs,
    canFight
  );

  const realSurvivors: Ship[] = [];
  const defenseRemaining: DefenseRemaining = {};

  const survivingDefenseById = new Map<number, Ship>();
  for (const ship of result.survivors) {
    if (isDefenseShip(ship)) {
      survivingDefenseById.set(ship.id, ship);
    } else {
      realSurvivors.push(ship as Ship);
    }
  }

  const planetsWithDefenseShips = new Set<number>();
  for (const ds of defenseShips) planetsWithDefenseShips.add(ds._defensePlanetId);
  for (const p of planetDefenses) {
    defenseRemaining[p.planetId] = planetsWithDefenseShips.has(p.planetId) ? 0 : p.defense;
  }

  for (const ds of defenseShips) {
    const survivor = survivingDefenseById.get(ds.id);
    const originalHp = ds._defenseOriginalHp;
    if (!survivor || survivor.hp <= 0 || originalHp <= 0) continue;
    const ratio = Math.min(1, survivor.hp / originalHp);
    defenseRemaining[ds._defensePlanetId] += ds._defenseScale * ratio;
  }

  for (const p of planetDefenses) {
    defenseRemaining[p.planetId] = Math.round(defenseRemaining[p.planetId] * 1000) / 1000;
  }

  return {
    survivors: realSurvivors,
    battles: result.battles,
    defenseRemaining,
  };
}
