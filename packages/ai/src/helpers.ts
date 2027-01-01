import type { AiGameState } from './types.js';
import type { Ship, ShipComponent } from '@mooo/shared';
import { designIsArmed, isEnvironmentColonizable } from '@mooo/shared';
import { getReachableStarIds, getOwnedStarIds, findPlanetById } from './scoring.js';

export { findPlanetById } from './scoring.js';

/** Get all star IDs that the server reports as explored. */
export function getExploredStarIds(state: AiGameState): Set<number> {
  return new Set(state.exploredStarIds);
}

/** True for an unarmed FTL design that is not a colony/troop/colonist ship. */
export function isScoutDesign(
  design: { components: string[] } | undefined,
  componentConfigs?: readonly ShipComponent[]
): boolean {
  if (!design) return false;
  const components = design.components;
  return (
    components.includes('ftl_drive') &&
    !components.includes('colony_base') &&
    !components.includes('colony_pod') &&
    !components.includes('troop_pod') &&
    !designIsArmed(design, componentConfigs)
  );
}

/** True for a design carrying a weapon component. */
export function isWarshipDesign(
  design: { components: string[] } | undefined,
  componentConfigs?: readonly ShipComponent[]
): boolean {
  return designIsArmed(design, componentConfigs);
}

/** True for a design carrying a troop pod component. */
export function isTroopTransportDesign(design: { components: string[] } | undefined): boolean {
  return design?.components.includes('troop_pod') ?? false;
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
