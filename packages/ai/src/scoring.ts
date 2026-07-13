import type { Star, Ship, PlanetWithStats } from '@mooo/shared';
import { starDistance as sharedStarDistance, computeReachableStars, getBlockadingPlayerIds, computeShipUpkeep, SHIP_UPKEEP_CONFIG } from '@mooo/shared';
import type { AiGameState } from './types.js';

/** Euclidean distance between two stars — re-exported from shared */
export { sharedStarDistance as starDistance };

/** Find a planet by ID in owned then explored planets */
export function findPlanetById(
  state: AiGameState,
  planetId: number,
): PlanetWithStats | undefined {
  return state.planets[String(planetId)]
    || Object.values(state.exploredPlanets).find((p) => p.id === planetId);
}

/** Get all stars, keyed by id */
export function getStarsById(state: AiGameState): Map<number, Star> {
  return new Map(state.stars.map((s) => [s.id, s]));
}

/** Get adjacent (within range) stars to a given star */
export function getAdjacentStars(star: Star, allStars: Star[], range: number): Star[] {
  return allStars.filter(
    (s) => s.id !== star.id && sharedStarDistance(star, s) <= range,
  );
}

/** Get the player's owned star IDs */
export function getOwnedStarIds(state: AiGameState): Set<number> {
  const ids = new Set<number>();
  for (const p of Object.values(state.planets)) {
    ids.add(p.star_id);
  }
  return ids;
}

/** Get explored but unowned planet info */
export function getUnownedPlanetsAt(state: AiGameState, starId: number): Record<string, PlanetWithStats> {
  const result: Record<string, PlanetWithStats> = {};
  for (const [id, p] of Object.entries(state.exploredPlanets)) {
    if (p.star_id === starId) {
      result[id] = p;
    }
  }
  return result;
}

/** Get build queue for a star */
export function getBuildQueueForStar(state: AiGameState, starId: number) {
  return state.shipBuildQueues[String(starId)] ?? [];
}

/** Check if a design already exists by name */
export function designExists(state: AiGameState, name: string): boolean {
  return state.shipDesigns.some((d) => d.name === name);
}

/** Get ships at a given star (not in transit, not at a planet) */
export function getShipsAtStar(state: AiGameState, starId: number): Ship[] {
  return state.ships.filter(
    (s) => s.location_type === 'star' && s.location_id === starId,
  );
}

/** Get ships at a given planet */
export function getShipsAtPlanet(state: AiGameState, planetId: number): Ship[] {
  return state.ships.filter(
    (s) => s.location_type === 'planet' && s.location_id === planetId,
  );
}

/** Get in-transit ships */
export function getTransitShips(state: AiGameState): Ship[] {
  return state.ships.filter((s) => s.location_type === 'transit');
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
    const blockaderIds = getBlockadingPlayerIds(
      state.ships,
      starId,
      state.shipComponents,
    );
    blockaderIds.delete(state.player.id);
    if (blockaderIds.size > 0) {
      excludedStarIds.add(starId);
    }
  }
  return computeReachableStars(
    state.stars, [...ownedStarIds], state.player.max_ship_range, excludedStarIds,
  );
}

/** Total population across owned planets */
export function getTotalPopulation(state: AiGameState): number {
  let total = 0;
  for (const p of Object.values(state.planets)) {
    if (p.owner_id === state.player.id) {
      total += p.population;
    }
  }
  return total;
}

/** Total industry across owned planets */
export function getTotalIndustry(state: AiGameState): number {
  let total = 0;
  for (const p of Object.values(state.planets)) {
    if (p.owner_id === state.player.id) {
      total += p.industry;
    }
  }
  return total;
}

/** Count of owned planets */
export function getOwnedPlanetCount(state: AiGameState): number {
  let count = 0;
  for (const p of Object.values(state.planets)) {
    if (p.owner_id === state.player.id) {
      count++;
    }
  }
  return count;
}

/** Get the player's detection range */
export function getDetectionRange(state: AiGameState): number {
  return state.player.detection_range;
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
export function getEnemyArmedShipsAtStar(
  state: AiGameState,
  starId: number,
): Ship[] {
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
 * Get the star IDs of spotted enemy ships.
 */
export function getSpottedEnemyStarIds(state: AiGameState): Set<number> {
  const ids = new Set<number>();
  for (const spotted of state.spottedEnemyShips) {
    if (spotted.location_type === 'star') {
      ids.add(spotted.location_id);
    }
  }
  return ids;
}

/**
 * Count total detected enemy ships (detected + spotted).
 */
export function getDetectedEnemyShipCount(state: AiGameState): number {
  return state.detectedEnemyShips.length
    + state.spottedEnemyShips.length;
}

/**
 * Get the star IDs where enemy ships are detected or spotted.
 */
export function getEnemyStarIds(state: AiGameState): Set<number> {
  const ids = new Set<number>();
  const starsById = getStarsById(state);

  for (const ship of state.detectedEnemyShips) {
    if (ship.location_type === 'star') {
      ids.add(ship.location_id);
    } else if (ship.location_type === 'planet') {
      const planet = findPlanetById(state, ship.location_id);
      if (planet) ids.add(planet.star_id);
    } else if (ship.location_type === 'transit' && ship.dest_star_id != null) {
      ids.add(ship.dest_star_id);
    }
  }

  for (const spotted of state.spottedEnemyShips) {
    if (spotted.location_type === 'star') {
      ids.add(spotted.location_id);
    }
    // Spotted planet ships don't expose star_id, skip
  }

  return ids;
}

/**
 * Get the star IDs where enemy armed ships are detected.
 */
export function getEnemyArmedStarIds(state: AiGameState): Set<number> {
  const ids = new Set<number>();
  const starsById = getStarsById(state);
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
 * Compute an estimate of per-turn credit income for the player.
 * Sum of GDP × credits_per_gdp across owned planets (no tech bonuses applied
 * here since the AI doesn't need high precision for this heuristic).
 */
export function estimateCreditIncome(state: AiGameState): number {
  let total = 0;
  const creditsPerGdp = state.player.credits_per_gdp ?? 0.5;
  for (const p of Object.values(state.planets)) {
    if (p.owner_id === state.player.id) {
      total += p.stats.current_gdp * creditsPerGdp;
    }
  }
  return total;
}

/**
 * Compute estimated per-turn ship upkeep cost using shared logic.
 */
export function estimateShipUpkeepCost(state: AiGameState): number {
  let total = 0;
  const ownedStarIds = getOwnedStarIds(state);
  const ownedPlanetIds = new Set<number>();
  for (const p of Object.values(state.planets)) {
    if (p.owner_id === state.player.id) {
      ownedPlanetIds.add(p.id);
    }
  }
  for (const ship of state.ships) {
    let isOwnStar = false;
    let isNeutralStar = false;
    let isTransit = ship.location_type === 'transit';

    if (ship.location_type === 'planet') {
      isOwnStar = ownedPlanetIds.has(ship.location_id);
      isNeutralStar = !isOwnStar;
    } else if (ship.location_type === 'star') {
      isOwnStar = ownedStarIds.has(ship.location_id);
      if (!isOwnStar) {
        isNeutralStar = true;
      }
    }

    total += computeShipUpkeep(
      ship as any,
      isOwnStar,
      isNeutralStar,
      isTransit,
      ship.is_blockading,
      state.hullSizes,
      state.shipComponents,
    );
  }
  return total;
}

/**
 * Check if the player is credit-deficient (upkeep exceeds income).
 */
export function isCreditDeficient(state: AiGameState): boolean {
  const income = estimateCreditIncome(state);
  const upkeep = estimateShipUpkeepCost(state);
  return upkeep > income + (state.player.credits ?? 0);
}
