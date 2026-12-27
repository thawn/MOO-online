import type {
  Ship,
  Planet,
  Star as StarType,
  ShipComponent,
  ShipHullSize,
  ShipDesign,
  Player,
} from '@mooo/shared';
import {
  aggregateAttackTargets,
  combineAttackTargetOrders,
  parsePdAttackOrders,
  resolveLocationCombatDetailed,
  resolveLocationCombatWithDefense,
  shouldOwnersEngage,
} from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';
import { treatyAllowsCombat } from '@mooo/shared';
import type { BattleResult, GroundBattleResult, TreatyType } from '@mooo/shared';

/** Mapping from player ID to their researched tech names (for component unlock). */
export type PlayerTechNames = Map<number, string[]>;

/**
 * Resolve space combat at all star/planet locations.
 * Returns the battles that occurred.
 */
/** Map of (minId,maxId) → treatyType for active treaties. */
import { treatyKey, type TreatyMap } from './treaties.js';
export type { TreatyMap };

/** Get the treaty type between two players, or undefined. */
function getPairTreaty(treatyMap: TreatyMap, id1: number, id2: number): TreatyType | undefined {
  return treatyMap.get(treatyKey(id1, id2));
}

/** Check if combat is allowed between two players given treaties. */
function canCombat(treatyMap: TreatyMap, id1: number, id2: number): boolean {
  const treaty = getPairTreaty(treatyMap, id1, id2);
  return treatyAllowsCombat(treaty);
}

export async function resolveSpaceCombat(
  ships: Ship[],
  allPlanets: Planet[],
  stars: StarType[],
  starsById: Map<number, StarType>,
  players: Player[],
  componentConfigs: ShipComponent[],
  hullConfigs: ShipHullSize[],
  allDesignsById: Map<number, ShipDesign>,
  playerTechNames: PlayerTechNames = new Map(),
  treatyMap: TreatyMap = new Map()
): Promise<(BattleResult | GroundBattleResult)[]> {
  const planetByStar = new Map<number, Planet[]>();
  for (const p of allPlanets) {
    const existing = planetByStar.get(p.star_id) ?? [];
    existing.push(p);
    planetByStar.set(p.star_id, existing);
  }

  const surrenderChances: Record<number, number> = {};
  const xenoFriendliness: Record<number, number> = {};
  for (const p of players) {
    surrenderChances[p.id] = p.surrender_chance ?? 0.2;
    xenoFriendliness[p.id] = p.xeno_friendliness ?? 1.0;
  }

  const byLocation = new Map<string, Ship[]>();
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  for (const ship of ships) {
    if (ship.location_type === 'transit') continue;
    const key = `${ship.location_type}:${ship.location_id}`;
    const group = byLocation.get(key) ?? [];
    group.push(ship);
    byLocation.set(key, group);
  }

  const allBattles: BattleResult[] = [];

  for (const [locationKey, locationShips] of byLocation) {
    const shipOwnerIds = new Set(locationShips.map((s) => s.owner_id));

    const isStar = locationKey.startsWith('star:');
    const starId = Number(locationKey.split(':')[1]);
    const star = starsById.get(starId);
    const starName = star?.name ?? `Star ${starId}`;

    const planetsAtStar = isStar ? (planetByStar.get(starId) ?? []) : [];
    const planetDefenses = planetsAtStar
      .filter((p) => p.owner_id !== null && (p.defense ?? 0) > 0)
      .map((p) => ({
        planetId: p.id,
        planetName: p.name ?? `Planet ${p.id}`,
        ownerId: p.owner_id!,
        defense: p.defense ?? 0,
      }));

    const ownerIds = new Set([...shipOwnerIds, ...planetDefenses.map((pd) => pd.ownerId)]);
    if (ownerIds.size <= 1) continue;

    const shipsByOwner = new Map<number, Ship[]>();
    for (const ship of locationShips) {
      const fleet = shipsByOwner.get(ship.owner_id) ?? [];
      fleet.push(ship);
      shipsByOwner.set(ship.owner_id, fleet);
    }

    const defendOnlyOwners = new Set(
      (star?.defend_only_owners ?? '').split(',').filter(Boolean).map(Number)
    );
    const pdAttackOrders = parsePdAttackOrders(star?.pd_attack_targets);

    // Explicit attack target orders per owner at this location (null = unrestricted).
    const targetOrders = new Map<number, Set<number> | null>();
    for (const ownerId of ownerIds) {
      const pdTargets = defendOnlyOwners.has(ownerId)
        ? null
        : (pdAttackOrders.get(ownerId) ?? null);
      targetOrders.set(
        ownerId,
        combineAttackTargetOrders(
          aggregateAttackTargets(shipsByOwner.get(ownerId) ?? []),
          pdTargets
        )
      );
    }
    const anyExplicitOrder = [...targetOrders.values()].some((order) => order !== null);

    // PD is defend-only by default; explicit attack orders opt it in for this turn.
    const pdAggressiveOwners = new Set<number>();
    for (const ownerId of pdAttackOrders.keys()) {
      if (!defendOnlyOwners.has(ownerId)) pdAggressiveOwners.add(ownerId);
    }

    async function resolveGroup(
      groupOwnerIds: number[],
      canFight?: (ownerA: number, ownerB: number) => boolean
    ): Promise<void> {
      if (groupOwnerIds.length <= 1) return;

      const groupOwnerSet = new Set(groupOwnerIds);
      const groupShips = locationShips.filter((s) => groupOwnerSet.has(s.owner_id));
      if (groupShips.length === 0) return;

      const enrichedForCombat = groupShips.map((s) => ({
        ...s,
        design: allDesignsById.get(s.design_id),
        is_stand_down: defendOnlyOwners.has(s.owner_id),
      })) as (Ship & { design: ShipDesign | undefined })[];

      const groupPlanetDefenses = planetDefenses.filter((pd) => groupOwnerSet.has(pd.ownerId));

      let survivorList: typeof enrichedForCombat;
      let battles: BattleResult[];
      let defenseRemaining: Record<number, number> | undefined;

      if (isStar && groupPlanetDefenses.length > 0) {
        const result = resolveLocationCombatWithDefense(
          enrichedForCombat,
          componentConfigs,
          hullConfigs,
          starName,
          starId,
          groupPlanetDefenses,
          surrenderChances,
          xenoFriendliness,
          undefined,
          playerTechNames,
          pdAggressiveOwners,
          canFight
        );
        survivorList = result.survivors as typeof enrichedForCombat;
        battles = result.battles;
        defenseRemaining = result.defenseRemaining;
      } else {
        const result = resolveLocationCombatDetailed(
          enrichedForCombat,
          componentConfigs,
          starName,
          starId,
          surrenderChances,
          xenoFriendliness,
          undefined,
          hullConfigs,
          canFight
        );
        survivorList = result.survivors as typeof enrichedForCombat;
        battles = result.battles;
      }
      allBattles.push(...battles);

      const survivorById = new Map<number, Ship>();
      for (const s of survivorList) {
        survivorById.set(s.id, s);
      }
      for (const s of groupShips) {
        const surv = survivorById.get(s.id);
        if (surv) {
          if (surv.hp !== s.hp || surv.owner_id !== s.owner_id) {
            await ShipsRepo.update(surv);
          }
        } else {
          await ShipsRepo.deleteById(s.id);
        }
      }

      if (defenseRemaining) {
        for (const [pid, defVal] of Object.entries(defenseRemaining)) {
          const planet = planetsById.get(Number(pid));
          if (planet && Math.abs((planet.defense ?? 0) - defVal) > 0.001) {
            await PlanetsRepo.updateColumn(Number(pid), 'defense', defVal);
            planet.defense = defVal;
          }
        }
      }
    }

    if (anyExplicitOrder) {
      // Explicit attack orders: resolve pairwise with treaty + target filtering.
      const canFight = (a: number, b: number): boolean => {
        if (!canCombat(treatyMap, a, b)) return false;
        return shouldOwnersEngage(a, b, targetOrders.get(a) ?? null, targetOrders.get(b) ?? null);
      };
      await resolveGroup([...ownerIds], canFight);
    } else {
      // No explicit orders: preserve treaty-based combat grouping.
      // Owners with NAG+ treaties between them must never share a group,
      // even if a third party connects them transitively.
      const ownerArray = [...ownerIds];
      const parent = new Map<number, number>();
      for (const o of ownerArray) parent.set(o, o);
      function find(x: number): number {
        while (parent.get(x) !== x) x = parent.get(x)!;
        return x;
      }
      function union(a: number, b: number) {
        const ra = find(a),
          rb = find(b);
        if (ra !== rb) parent.set(ra, rb);
      }
      for (let i = 0; i < ownerArray.length; i++) {
        for (let j = i + 1; j < ownerArray.length; j++) {
          if (canCombat(treatyMap, ownerArray[i], ownerArray[j])) {
            union(ownerArray[i], ownerArray[j]);
          }
        }
      }
      const rawGroups: number[][] = [];
      const rawGroupMap = new Map<number, number[]>();
      for (const o of ownerArray) {
        const root = find(o);
        if (!rawGroupMap.has(root)) rawGroupMap.set(root, []);
        rawGroupMap.get(root)!.push(o);
      }
      for (const g of rawGroupMap.values()) rawGroups.push(g);

      function hasNagPair(group: number[]): boolean {
        for (let i = 0; i < group.length; i++) {
          for (let j = i + 1; j < group.length; j++) {
            if (!canCombat(treatyMap, group[i], group[j])) return true;
          }
        }
        return false;
      }

      const validGroups: number[][] = [];
      function splitIfNag(group: number[]): void {
        if (group.length <= 1 || !hasNagPair(group)) {
          if (group.length >= 1) validGroups.push(group);
          return;
        }
        let nagA = -1,
          nagB = -1;
        outer: for (let i = 0; i < group.length; i++) {
          for (let j = i + 1; j < group.length; j++) {
            if (!canCombat(treatyMap, group[i], group[j])) {
              nagA = group[i];
              nagB = group[j];
              break outer;
            }
          }
        }
        const others = group.filter((o) => o !== nagA && o !== nagB);
        const bCanFight = others.filter((o) => canCombat(treatyMap, nagB, o));
        const bCannotFight = others.filter((o) => !canCombat(treatyMap, nagB, o));
        splitIfNag([nagB, ...bCanFight]);
        splitIfNag([nagA, ...bCannotFight]);
      }
      for (const g of rawGroups) {
        splitIfNag(g);
      }

      for (const groupOwnerIds of validGroups) {
        await resolveGroup(groupOwnerIds);
      }
    }
  }

  // Clean up empty fleets
  const emptyFleetIds = await FleetsRepo.getEmptyFleetIds();
  for (const fid of emptyFleetIds) {
    await FleetsRepo.deleteById(fid);
  }

  return allBattles;
}
