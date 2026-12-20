import type { Star, Ship, PlanetWithStats } from '@mooo/shared';
import {
  starDistance as sharedStarDistance,
  computeReachableStars,
  getBlockadingPlayerIds,
} from '@mooo/shared';
import type { AiGameState } from './types.js';

/** Euclidean distance between two stars — re-exported from shared */
export { sharedStarDistance as starDistance };

/** Find a planet by ID in owned then explored planets */
export function findPlanetById(state: AiGameState, planetId: number): PlanetWithStats | undefined {
  return (
    state.planets[String(planetId)] ||
    Object.values(state.exploredPlanets).find((p) => p.id === planetId)
  );
}

/** Get all stars, keyed by id */
export function getStarsById(state: AiGameState): Map<number, Star> {
  return new Map(state.stars.map((s) => [s.id, s]));
}

/** Get the player's owned star IDs */
export function getOwnedStarIds(state: AiGameState): Set<number> {
  const ids = new Set<number>();
  for (const p of Object.values(state.planets)) {
    ids.add(p.star_id);
  }
  return ids;
}

/** Get build queue for a star */
export function getBuildQueueForStar(state: AiGameState, starId: number) {
  return state.shipBuildQueues[String(starId)] ?? [];
}

/** Check if a design already exists by name */
export function designExists(state: AiGameState, name: string): boolean {
  return state.shipDesigns.some((d) => d.name === name);
}

/** Get the player's homeworld by matching homeworld_name */
export function getHomeworld(state: AiGameState): PlanetWithStats | null {
  for (const p of Object.values(state.planets)) {
    if (p.owner_id === state.player.id && p.name === state.player.homeworld_name) {
      return p;
    }
  }
  return null;
}

/** Get the star ID of the player's homeworld */
export function getHomeworldStarId(state: AiGameState): number | null {
  const hw = getHomeworld(state);
  return hw?.star_id ?? null;
}

/** Get all star IDs reachable from owned territory (within max_ship_range of any owned star) */
export function getReachableStarIds(state: AiGameState): Set<number> {
  const ownedStarIds = getOwnedStarIds(state);

  // Exclude enemy-blockaded owned stars from range base set
  const excludedStarIds = new Set<number>();
  for (const starId of ownedStarIds) {
    const blockaderIds = getBlockadingPlayerIds(state.ships, starId, state.shipComponents);
    blockaderIds.delete(state.player.id);
    if (blockaderIds.size > 0) {
      excludedStarIds.add(starId);
    }
  }
  return computeReachableStars(
    state.stars,
    [...ownedStarIds],
    state.player.max_ship_range,
    excludedStarIds
  );
}

/**
 * Returns true when the AI is in expansion phase:
 * opponents have not yet been detected.
 */
export function isExpansionPhase(state: AiGameState): boolean {
  return state.detectedEnemyShips.length === 0 && state.spottedEnemyShips.length === 0;
}

/**
 * Returns true when any detected enemy ship carries troop pods.
 */
export function hasDetectedTroopShips(state: AiGameState): boolean {
  for (const ship of state.detectedEnemyShips) {
    if (ship.troops != null && ship.troops <= 0) continue;
    const design = ship.design as { components: string[] } | undefined;
    if (design?.components.includes('troop_pod')) return true;
  }
  // Spotted ships only expose hull size and name, not components — can't determine.
  return false;
}

/**
 * Check if a ship is armed (has any weapon component).
 */
function isArmedShip(ship: Ship): boolean {
  const design = ship.design as { components: Array<string> } | undefined;
  return design?.components.some((c: string) => c.includes('weapon')) ?? false;
}

/**
 * Estimate visible enemy military strength from fog-of-war information.
 * Armed detected ships count 1 each, spotted ships count 0.5 (loadout unknown),
 * and known enemy planets with planetary defense count 0.5 each.
 */
export function estimateVisibleEnemyMilitary(state: AiGameState): number {
  let strength = 0;
  for (const ship of state.detectedEnemyShips) {
    if (isArmedShip(ship)) strength += 1;
  }
  strength += state.spottedEnemyShips.length * 0.5;
  for (const planet of Object.values(state.exploredPlanets)) {
    if (
      planet.owner_id !== null &&
      planet.owner_id !== state.player.id &&
      (planet.defense ?? 0) > 0
    ) {
      strength += 0.5;
    }
  }
  return strength;
}

/**
 * Get enemy armed ships at a given star system.
 */
export function getEnemyArmedShipsAtStar(state: AiGameState, starId: number): Ship[] {
  const result: Ship[] = [];
  for (const ship of state.detectedEnemyShips) {
    if (!isArmedShip(ship)) continue;
    if (ship.location_type === 'star' && ship.location_id === starId) {
      result.push(ship);
    } else if (ship.location_type === 'planet') {
      const planet = findPlanetById(state, ship.location_id);
      if (planet?.star_id === starId) {
        result.push(ship);
      }
    }
  }
  return result;
}

/**
 * Get the star IDs where enemy armed ships are detected.
 */
export function getEnemyArmedStarIds(state: AiGameState): Set<number> {
  const ids = new Set<number>();
  const { player } = state;

  for (const ship of state.detectedEnemyShips) {
    if (!isArmedShip(ship)) continue;
    if (ship.location_type === 'star') {
      ids.add(ship.location_id);
    } else if (ship.location_type === 'planet') {
      const planet = findPlanetById(state, ship.location_id);
      if (planet) ids.add(planet.star_id);
    } else if (ship.location_type === 'transit' && ship.dest_star_id != null) {
      ids.add(ship.dest_star_id);
    }
  }

  // Also mark stars with enemy planets that have planetary defense
  for (const planet of Object.values(state.exploredPlanets)) {
    if (planet.owner_id === null || planet.owner_id === player.id) continue;
    if ((planet.defense ?? 0) > 0) {
      ids.add(planet.star_id);
    }
  }

  return ids;
}
