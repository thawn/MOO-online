import type { Ship } from '../types/ship.js';

/**
 * Parse a ship's persisted attack_targets CSV.
 * Returns null when the ship has no explicit attack order (unrestricted),
 * or an array of target player IDs (possibly empty = engage nobody).
 */
export function parseAttackTargets(raw: string | null | undefined): number[] | null {
  if (raw == null) return null;
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0);
}

/** Serialize target player IDs for persistence. Empty array = explicit engage nobody. */
export function serializeAttackTargets(ids: number[] | null | undefined): string | null {
  if (ids == null) return null;
  return [...new Set(ids)].sort((a, b) => a - b).join(',');
}

/**
 * Whether any of the given ships carries an explicit attack order targeting
 * `opponentId`. Explicit empty orders ("engage nobody") return false.
 */
export function hasExplicitAttackOrderAgainst(ships: readonly Ship[], opponentId: number): boolean {
  return ships.some((ship) => {
    const parsed = parseAttackTargets(ship.attack_targets);
    return parsed !== null && parsed.includes(opponentId);
  });
}

/**
 * Aggregate explicit attack orders for an owner's ships at one location.
 * Returns null when none of the owner's ships have an explicit order.
 */
export function aggregateAttackTargets(ships: Ship[]): Set<number> | null {
  let hasOrder = false;
  const targets = new Set<number>();
  for (const ship of ships) {
    const parsed = parseAttackTargets(ship.attack_targets);
    if (parsed === null) continue;
    hasOrder = true;
    for (const id of parsed) targets.add(id);
  }
  return hasOrder ? targets : null;
}

/**
 * Whether two owners should engage in combat at a location, given treaty
 * permission and per-owner attack target orders.
 *
 * If neither side has an explicit order, combat proceeds as usual.
 * If either side has an explicit order, combat occurs only when at least one
 * side targets the other.
 */
export function shouldOwnersEngage(
  ownerA: number,
  ownerB: number,
  targetOrderA: Set<number> | null,
  targetOrderB: Set<number> | null
): boolean {
  if (targetOrderA === null && targetOrderB === null) return true;
  return targetOrderA?.has(ownerB) === true || targetOrderB?.has(ownerA) === true;
}

/** Normalize target IDs for planetary defense orders (non-empty sorted unique). */
function normalizePdTargets(ids: readonly unknown[]): number[] {
  return [...new Set(ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))].sort(
    (a, b) => a - b
  );
}

/**
 * Parse the persisted per-owner planetary defense attack order map.
 * Only non-empty orders are stored; missing owners default to defend-only.
 */
export function parsePdAttackOrders(raw: string | null | undefined): Map<number, number[]> {
  const orders = new Map<number, number[]>();
  if (!raw) return orders;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return orders;
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const ownerId = Number(key);
      if (!Number.isInteger(ownerId) || ownerId <= 0 || !Array.isArray(value)) continue;
      const targets = normalizePdTargets(value);
      if (targets.length > 0) orders.set(ownerId, targets);
    }
  } catch {
    return orders;
  }

  return orders;
}

/** Serialize the per-owner planetary defense attack order map for persistence. */
export function serializePdAttackOrders(orders: ReadonlyMap<number, readonly number[]>): string {
  const serialized: Record<string, number[]> = {};
  for (const ownerId of [...orders.keys()].sort((a, b) => a - b)) {
    if (!Number.isInteger(ownerId) || ownerId <= 0) continue;
    const targets = normalizePdTargets(orders.get(ownerId) ?? []);
    if (targets.length > 0) serialized[String(ownerId)] = targets;
  }
  return Object.keys(serialized).length > 0 ? JSON.stringify(serialized) : '';
}

/** Return the explicit PD attack targets for an owner, or null for defend-only. */
export function getPdAttackTargets(
  raw: string | null | undefined,
  ownerId: number
): number[] | null {
  const targets = parsePdAttackOrders(raw).get(ownerId);
  return targets && targets.length > 0 ? targets : null;
}

/**
 * Combine ship attack orders with an explicit PD attack order for one owner at
 * one location. A missing/empty PD order leaves ship orders unchanged.
 */
export function combineAttackTargetOrders(
  shipOrder: Set<number> | null,
  pdTargets: readonly number[] | null
): Set<number> | null {
  if (pdTargets === null || pdTargets.length === 0) return shipOrder;
  const combined = new Set(shipOrder ?? []);
  for (const targetId of pdTargets) combined.add(targetId);
  return combined;
}

export interface PresencePlanet {
  id: number;
  star_id: number;
  owner_id: number | null;
}

export interface PresenceShip {
  owner_id: number;
  location_type: string;
  location_id: number;
}

/**
 * Return sorted opponent player IDs present in a star system, combining
 * planet owners and non-transit ship owners at the star or orbiting its planets.
 */
export function getPresentOwnersAtStar(
  starId: number,
  playerId: number,
  planets: readonly PresencePlanet[],
  ships: readonly PresenceShip[]
): number[] {
  const owners = new Set<number>();
  const planetIds = new Set<number>();
  for (const planet of planets) {
    if (planet.star_id !== starId) continue;
    planetIds.add(planet.id);
    if (planet.owner_id != null && planet.owner_id !== playerId) owners.add(planet.owner_id);
  }
  for (const ship of ships) {
    if (ship.owner_id === playerId || ship.location_type === 'transit') continue;
    if (ship.location_type === 'star' && ship.location_id === starId) {
      owners.add(ship.owner_id);
    } else if (ship.location_type === 'planet' && planetIds.has(ship.location_id)) {
      owners.add(ship.owner_id);
    }
  }
  return [...owners].sort((a, b) => a - b);
}
