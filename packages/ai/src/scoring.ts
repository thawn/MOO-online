import type { Star, Ship, PlanetWithStats } from '@mooo/shared';
import {
  starDistance as sharedStarDistance,
  computeReachableStars,
  getBlockadingPlayerIds,
  computeTotalUpkeep,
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

/**
 * Heuristic per-turn credit income estimate.
 * Sum of precomputed planetary GDP × the player's real credits_per_gdp rate.
 * Tech bonuses are intentionally omitted because the AI only needs a rough
 * deficiency signal, not an exact projection.
 */
export function estimateCreditIncome(state: AiGameState): number {
  let total = 0;
  const creditsPerGdp = state.player.credits_per_gdp;
  for (const p of Object.values(state.planets)) {
    if (p.owner_id === state.player.id) {
      total += p.stats.current_gdp * creditsPerGdp;
    }
  }
  return total;
}

/**
 * Compute estimated per-turn ship upkeep cost using the shared upkeep model
 * with explicit ownership sets derived from AI state.
 */
export function estimateShipUpkeepCost(state: AiGameState): number {
  const ownedPlanetIds = new Set<number>();
  const ownedStarIds = new Set<number>();
  const opponentStarIds = new Set<number>();

  for (const p of Object.values(state.planets)) {
    if (p.owner_id === state.player.id) {
      ownedPlanetIds.add(p.id);
      ownedStarIds.add(p.star_id);
    } else if (p.owner_id !== null) {
      opponentStarIds.add(p.star_id);
    }
  }
  for (const p of Object.values(state.exploredPlanets)) {
    if (p.owner_id !== null && p.owner_id !== state.player.id) {
      opponentStarIds.add(p.star_id);
    }
  }

  return computeTotalUpkeep(
    state.ships,
    ownedPlanetIds,
    ownedStarIds,
    opponentStarIds,
    state.hullSizes,
    state.shipComponents
  );
}

/**
 * Check if the player is credit-deficient (upkeep exceeds income).
 */
export function isCreditDeficient(state: AiGameState): boolean {
  const income = estimateCreditIncome(state);
  const upkeep = estimateShipUpkeepCost(state);
  return upkeep > income + (state.player.credits ?? 0);
}
