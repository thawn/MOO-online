import type {
  Ship,
  Planet,
  Star as StarType,
  ShipComponent,
  ShipHullSize,
  ShipDesign,
  Player,
} from '@mooo/shared';
import { resolveLocationCombatDetailed, resolveLocationCombatWithDefense } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';
import type { BattleResult, GroundBattleResult } from '@mooo/shared';

/** Mapping from player ID to their researched tech IDs. */
export type PlayerTechIds = Map<number, number[]>;

/**
 * Resolve space combat at all star/planet locations.
 * Returns the battles that occurred.
 */
export async function resolveSpaceCombat(
  ships: Ship[],
  allPlanets: Planet[],
  stars: StarType[],
  starsById: Map<number, StarType>,
  players: Player[],
  componentConfigs: ShipComponent[],
  hullConfigs: ShipHullSize[],
  allDesignsById: Map<number, ShipDesign>,
  playerTechIds: PlayerTechIds = new Map()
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
    const star = stars.find((s) => s.id === starId);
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

    const defendOnlyOwners = new Set(
      (star?.defend_only_owners ?? '').split(',').filter(Boolean).map(Number)
    );
    const enrichedForCombat = locationShips.map((s) => ({
      ...s,
      design: allDesignsById.get(s.design_id),
      is_stand_down: defendOnlyOwners.has(s.owner_id),
    })) as (Ship & { design: ShipDesign | undefined })[];

    let survivorList: typeof enrichedForCombat;
    let battles: BattleResult[];
    let defenseRemaining: Record<number, number> | undefined;

    if (isStar && planetDefenses.length > 0) {
      const result = resolveLocationCombatWithDefense(
        enrichedForCombat,
        componentConfigs,
        hullConfigs,
        starName,
        starId,
        planetDefenses,
        surrenderChances,
        xenoFriendliness,
        undefined,
        playerTechIds,
        defendOnlyOwners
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
        xenoFriendliness
      );
      survivorList = result.survivors as typeof enrichedForCombat;
      battles = result.battles;
    }
    allBattles.push(...battles);

    if (defenseRemaining) {
      for (const [pid, defVal] of Object.entries(defenseRemaining)) {
        const planet = planetsById.get(Number(pid));
        if (planet && Math.abs((planet.defense ?? 0) - defVal) > 0.001) {
          await PlanetsRepo.updateColumn(Number(pid), 'defense', defVal);
          planet.defense = defVal;
        }
      }
    }

    const survivorIds = new Set(survivorList.map((s) => s.id));

    for (const survivor of survivorList) {
      await ShipsRepo.update(survivor);
    }

    for (const ship of locationShips) {
      if (!survivorIds.has(ship.id)) {
        await ShipsRepo.deleteById(ship.id);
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
