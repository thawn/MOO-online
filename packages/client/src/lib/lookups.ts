import type { Ship, GameStateResponse, PlanetWithStats, Star, ShipDesign, Fleet } from '@mooo/shared';

/**
 * Build a lookup map from an array of objects with an `id` property.
 *
 * @example
 * const starById = byId(stars);
 * starById.get(42); // Star with id 42
 */
export function byId<T extends { id: number }>(items: readonly T[]): Map<number, T> {
  return new Map(items.map((item) => [item.id, item]));
}

/**
 * Resolve the star ID a ship is currently at.
 * - `'star'` → `ship.location_id`
 * - `'planet'` → star ID of the planet (looked up from the provided planets)
 * - `'transit'` → `null`
 */
export function resolveShipStarId(
  ship: Ship,
  planets: PlanetWithStats[],
): number | null {
  if (ship.location_type === 'star') return ship.location_id;
  if (ship.location_type === 'planet') {
    const planet = planets.find((p) => p.id === ship.location_id);
    return planet?.star_id ?? null;
  }
  return null;
}

/**
 * Find all own ships present at a given star system (both star-level and
 * orbiting planets within that system).
 */
export function findShipsAtStar(
  ships: Ship[],
  starId: number,
  planets: PlanetWithStats[],
): Ship[] {
  const planetIdsAtStar = new Set(
    planets.filter((p) => p.star_id === starId).map((p) => p.id),
  );
  return ships.filter((s) => {
    if (s.location_type === 'star') return s.location_id === starId;
    if (s.location_type === 'planet') return planetIdsAtStar.has(s.location_id);
    return false;
  });
}

/**
 * Get the ships at a star (not in transit, not orbiting planets).
 */
export function findShipsAtStarLevel(
  ships: Ship[],
  starId: number,
): Ship[] {
  return ships.filter((s) => s.location_type === 'star' && s.location_id === starId);
}

/**
 * Get the ships orbiting any planet within a star system.
 */
export function findShipsOrbitingPlanets(
  ships: Ship[],
  starId: number,
  planets: PlanetWithStats[],
): Ship[] {
  const planetIdsAtStar = new Set(
    planets.filter((p) => p.star_id === starId).map((p) => p.id),
  );
  return ships.filter(
    (s) => s.location_type === 'planet' && planetIdsAtStar.has(s.location_id),
  );
}
