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
