/**
 * Pure ship categorization and grouping logic for the galaxy map.
 *
 * All functions are side-effect-free and take their dependencies
 * as parameters (shipComponents, playerColors, planetStarByPlanetId).
 */

import type { Ship, ShipSpotted, ShipComponent } from '@mooo/shared';
import { computeShipAttack, designHasColonyBase } from '@mooo/shared';

export type ShipCategory = 'colony' | 'armed' | 'unarmed';

const categoryPriority: Record<ShipCategory, number> = {
  armed: 3,
  colony: 2,
  unarmed: 1,
};

const categoryOrder: ShipCategory[] = ['colony', 'armed', 'unarmed'];

export function getShipCategory(ship: Ship, shipComponents: ShipComponent[]): ShipCategory {
  const design = ship.design;
  if (!design) return 'unarmed';
  if (designHasColonyBase(design)) return 'colony';
  if (computeShipAttack(design.components, shipComponents) > 0) return 'armed';
  return 'unarmed';
}

/** 0-based index of cat among the categories that are present. */
export function getCategoryIndex(cat: ShipCategory, presentCategories: Set<ShipCategory>): number {
  const catIndex = categoryOrder.indexOf(cat);
  let offset = 0;
  for (const c of categoryOrder) {
    if (!presentCategories.has(c)) continue;
    if (categoryOrder.indexOf(c) <= catIndex) offset++;
  }
  return offset - 1;
}

// ── Grouping interfaces ──────────────────────────────────────────────────────

export interface OwnShipCategoryGroup {
  ships: Ship[];
  category: ShipCategory;
}

export interface DetectedShipGroup {
  ships: Ship[];
  color: string;
  category: ShipCategory;
}

export interface SpottedShipGroup {
  ships: ShipSpotted[];
  color: string;
}

export interface TransitShipGroup {
  ships: Ship[];
  category: ShipCategory;
}

// ── Pure grouping functions ──────────────────────────────────────────────────

export function shipStarId(
  ship: Pick<Ship | ShipSpotted, 'location_type' | 'location_id'> & { star_id?: number | null },
  planetStarByPlanetId: Record<number, number>
): number | null {
  if (ship.location_type === 'star' || ship.location_type === 'transit') return ship.location_id;
  if (ship.star_id != null) return ship.star_id;
  return planetStarByPlanetId[ship.location_id] ?? null;
}

function isStationed(s: Ship | ShipSpotted): boolean {
  return s.location_type === 'star' || s.location_type === 'planet';
}

export function groupOwnShipsByStar(
  ownShips: Ship[],
  planetStarByPlanetId: Record<number, number>
): Record<number, number> {
  return ownShips.filter(isStationed).reduce(
    (acc, s) => {
      const starId = shipStarId(s, planetStarByPlanetId);
      if (starId !== null) acc[starId] = (acc[starId] ?? 0) + 1;
      return acc;
    },
    {} as Record<number, number>
  );
}

export function groupOwnShipsAllByStar(
  ownShips: Ship[],
  planetStarByPlanetId: Record<number, number>
): Record<number, Ship[]> {
  return ownShips.filter(isStationed).reduce(
    (acc, s) => {
      const starId = shipStarId(s, planetStarByPlanetId);
      if (starId !== null) (acc[starId] ??= []).push(s);
      return acc;
    },
    {} as Record<number, Ship[]>
  );
}

export function groupOwnShipsByStarCategory(
  ownShips: Ship[],
  planetStarByPlanetId: Record<number, number>,
  shipComponents: ShipComponent[]
): Record<string, OwnShipCategoryGroup> {
  return ownShips.filter(isStationed).reduce(
    (acc, s) => {
      const starId = shipStarId(s, planetStarByPlanetId);
      if (starId === null) return acc;
      const cat = getShipCategory(s, shipComponents);
      const key = `${starId}_${cat}`;
      (acc[key] ??= { ships: [], category: cat }).ships.push(s);
      return acc;
    },
    {} as Record<string, OwnShipCategoryGroup>
  );
}

export function buildCategoriesSetByStar(
  groups: Record<string, OwnShipCategoryGroup>
): Record<number, Set<ShipCategory>> {
  return Object.values(groups).reduce(
    (acc, group) => {
      const keyStr = Object.keys(groups).find((k) => groups[k] === group)!;
      const starId = Number(keyStr.split('_')[0]);
      if (!(starId in acc)) acc[starId] = new Set();
      acc[starId].add(group.category);
      return acc;
    },
    {} as Record<number, Set<ShipCategory>>
  );
}

export function groupOwnShipsFirstByStar(
  ownShips: Ship[],
  planetStarByPlanetId: Record<number, number>
): Record<number, Ship> {
  return ownShips.filter(isStationed).reduce(
    (acc, s) => {
      const starId = shipStarId(s, planetStarByPlanetId);
      if (starId !== null && !(starId in acc)) acc[starId] = s;
      return acc;
    },
    {} as Record<number, Ship>
  );
}

export function groupDetectedShipsByStar(
  detectedShips: Ship[],
  planetStarByPlanetId: Record<number, number>
): Record<number, number> {
  return detectedShips.filter(isStationed).reduce(
    (acc, s) => {
      const starId = shipStarId(s, planetStarByPlanetId);
      if (starId !== null) acc[starId] = (acc[starId] ?? 0) + 1;
      return acc;
    },
    {} as Record<number, number>
  );
}

export function groupDetectedShipsByStarOwnerCat(
  detectedShips: Ship[],
  planetStarByPlanetId: Record<number, number>,
  playerColors: Record<number, string>,
  shipComponents: ShipComponent[]
): Record<string, DetectedShipGroup> {
  return detectedShips.filter(isStationed).reduce(
    (acc, s) => {
      const starId = shipStarId(s, planetStarByPlanetId);
      if (starId === null) return acc;
      const cat = getShipCategory(s, shipComponents);
      const key = `${starId}_${s.owner_id}_${cat}`;
      (acc[key] ??= {
        ships: [],
        color: playerColors[s.owner_id] ?? '#ff8800',
        category: cat,
      }).ships.push(s);
      return acc;
    },
    {} as Record<string, DetectedShipGroup>
  );
}

export function buildDetectedCategoriesSetByStarOwner(
  groups: Record<string, DetectedShipGroup>
): Record<string, Set<ShipCategory>> {
  return Object.values(groups).reduce(
    (acc, group) => {
      const keyStr = Object.keys(groups).find((k) => groups[k] === group)!;
      const parts = keyStr.split('_');
      const groupKey = `${parts[0]}_${parts[1]}`;
      if (!(groupKey in acc)) acc[groupKey] = new Set();
      acc[groupKey].add(group.category);
      return acc;
    },
    {} as Record<string, Set<ShipCategory>>
  );
}

export function groupSpottedShipsByStar(
  spottedShips: ShipSpotted[],
  planetStarByPlanetId: Record<number, number>
): Record<number, number> {
  return spottedShips.filter(isStationed).reduce(
    (acc, s) => {
      const starId = shipStarId(s, planetStarByPlanetId);
      if (starId !== null) acc[starId] = (acc[starId] ?? 0) + 1;
      return acc;
    },
    {} as Record<number, number>
  );
}

export function groupSpottedShipsByStarOwner(
  spottedShips: ShipSpotted[],
  planetStarByPlanetId: Record<number, number>
): Record<string, SpottedShipGroup> {
  return spottedShips.filter(isStationed).reduce(
    (acc, s) => {
      const starId = shipStarId(s, planetStarByPlanetId);
      if (starId === null) return acc;
      const key = `${starId}_${s.owner_id}`;
      (acc[key] ??= { ships: [], color: '#888888' }).ships.push(s);
      return acc;
    },
    {} as Record<string, SpottedShipGroup>
  );
}

export function transitGroupKey(ship: Ship): string {
  return `${ship.location_id}_${ship.dest_star_id ?? -1}_${ship.transit_progress}`;
}

export function groupOwnTransitShips(
  ownShips: Ship[],
  shipComponents: ShipComponent[]
): TransitShipGroup[] {
  const groups = new Map<string, TransitShipGroup>();
  for (const s of ownShips) {
    if (s.location_type !== 'transit') continue;
    const key = transitGroupKey(s);
    const existing = groups.get(key);
    const cat = getShipCategory(s, shipComponents);
    if (!existing || categoryPriority[cat] > categoryPriority[existing.category]) {
      if (existing) {
        existing.category = cat;
      } else {
        groups.set(key, { ships: [], category: cat });
      }
    }
    const group = groups.get(key)!;
    group.ships.push(s);
  }
  return Array.from(groups.values());
}

export function groupDetectedTransitShips(
  detectedShips: Ship[],
  shipComponents: ShipComponent[]
): TransitShipGroup[] {
  const groups = new Map<string, TransitShipGroup>();
  for (const s of detectedShips) {
    if (s.location_type !== 'transit') continue;
    const key = `${s.owner_id}_${transitGroupKey(s)}`;
    const existing = groups.get(key);
    const cat = getShipCategory(s, shipComponents);
    if (!existing || categoryPriority[cat] > categoryPriority[existing.category]) {
      if (existing) {
        existing.category = cat;
      } else {
        groups.set(key, { ships: [], category: cat });
      }
    }
    const group = groups.get(key)!;
    group.ships.push(s);
  }
  return Array.from(groups.values());
}
