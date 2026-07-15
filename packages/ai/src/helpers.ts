import type { AiGameState } from './types.js';
import type { Ship } from '@mooo/shared';
import { isEnvironmentColonizable } from '@mooo/shared';
import { getReachableStarIds, getOwnedStarIds, findPlanetById } from './scoring.js';

export { findPlanetById } from './scoring.js';

/**
 * Get all star IDs that have been explored (have planets in either
 * the owned or explored planets map).
 */
export function getExploredStarIds(state: AiGameState): Set<number> {
  const ids = new Set<number>();
  for (const [, p] of Object.entries(state.planets)) ids.add(p.star_id);
  for (const [, p] of Object.entries(state.exploredPlanets)) ids.add(p.star_id);
  return ids;
}

/**
 * Get the star ID a ship is currently at. Returns null for ships in transit.
 */
export function getShipStarId(state: AiGameState, ship: Ship): number | null {
  if (ship.location_type === 'star') return ship.location_id;
  if (ship.location_type === 'planet') {
    const planet = findPlanetById(state, ship.location_id);
    return planet?.star_id ?? null;
  }
  return null;
}

/**
 * Compare function that sorts ships to non-FTL first (so they get used up
 * before the more versatile FTL ships are dispatched).
 */
export function sortNonFtlFirst(shipA: Ship, shipB: Ship): number {
  const aHasFtl =
    (shipA.design as { components: string[] } | undefined)?.components.includes('ftl_drive') ??
    false;
  const bHasFtl =
    (shipB.design as { components: string[] } | undefined)?.components.includes('ftl_drive') ??
    false;
  return aHasFtl ? 1 : bHasFtl ? -1 : 0;
}

/**
 * Check if there are colonizable planets at reachable stars not yet owned.
 */
export function hasReachableColonizablePlanets(state: AiGameState): boolean {
  const reachableStarIds = getReachableStarIds(state);
  const ownedStarIds = getOwnedStarIds(state);
  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    if (
      planet.owner_id === null &&
      reachableStarIds.has(planet.star_id) &&
      !ownedStarIds.has(planet.star_id)
    ) {
      if (isEnvironmentColonizable(planet.environment, state.player)) {
        return true;
      }
    }
  }
  return false;
}
