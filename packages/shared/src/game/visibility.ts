/**
 * Ship visibility computation.
 *
 * Visibility rules:
 * - A player always sees their own ships.
 * - Enemy ships within `detection_range` of an owned planet are DETECTED (full detail).
 * - Enemy ships within `ship_detection_range` of an own ship are DETECTED (full detail).
 * - Enemy ships within 2× those ranges are SPOTTED (limited: position + design name only).
 *
 * All distances are Euclidean on the 0–1 galaxy map.
 */

import type { Ship, ShipSpotted } from '../types/ship.js';
import type { Star } from '../types/star.js';
import type { Planet } from '../types/planet.js';

export interface VisibilityResult {
  own: Ship[];
  detected: Ship[];
  spotted: ShipSpotted[];
}

/**
 * Euclidean distance between two points on the 0–1 map.
 */
function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Get the position of a ship on the galaxy map.
 * In-transit ships are interpolated between origin and destination.
 */
function shipPosition(
  ship: Ship,
  starsById: Map<number, Star>,
  planetsById: Map<number, Planet>,
): { x: number; y: number } | null {
  if (ship.location_type === 'transit') {
    // origin is stored in location_id for transit ships
    const origin = starsById.get(ship.location_id);
    const dest = ship.dest_star_id != null ? starsById.get(ship.dest_star_id) : null;
    if (!origin || !dest) return null;
    return {
      x: origin.x + (dest.x - origin.x) * ship.transit_progress,
      y: origin.y + (dest.y - origin.y) * ship.transit_progress,
    };
  }
  if (ship.location_type === 'star') {
    const star = starsById.get(ship.location_id);
    return star ? { x: star.x, y: star.y } : null;
  }
  const planet = planetsById.get(ship.location_id);
  if (!planet) return null;
  const star = starsById.get(planet.star_id);
  return star ? { x: star.x, y: star.y } : null;
}

/**
 * Compute which enemy ships are visible to a given player.
 *
 * @param currentPlayerId  The observing player's id.
 * @param allShips         All ships in the game world (from all players).
 * @param ownedPlanets     Planets owned by the current player.
 * @param stars            All stars (for position lookup).
 * @param detectionRange   Planet-based detection radius (e.g. 0.05).
 * @param shipDetectionRange  Ship-based detection radius (e.g. 0.01).
 */
export function computeVisibleShips(
  currentPlayerId: number,
  allShips: Ship[],
  ownedPlanets: Planet[],
  allPlanets: Planet[],
  stars: Star[],
  detectionRange: number,
  shipDetectionRange: number,
): VisibilityResult {
  const starsById = new Map(stars.map((s) => [s.id, s]));
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));

  // Build owned planet positions (keyed to their star)
  const ownedPlanetStarPositions: { x: number; y: number }[] = [];
  for (const planet of ownedPlanets) {
    const star = starsById.get(planet.star_id);
    if (star) ownedPlanetStarPositions.push({ x: star.x, y: star.y });
  }

  const ownShips = allShips.filter((s) => s.owner_id === currentPlayerId);
  const enemyShips = allShips.filter((s) => s.owner_id !== currentPlayerId);

  // Build own ship positions
  const ownShipPositions: { x: number; y: number }[] = [];
  for (const ship of ownShips) {
    const pos = shipPosition(ship, starsById, planetsById);
    if (pos) ownShipPositions.push(pos);
  }

  const detected: Ship[] = [];
  const spottedSet = new Set<number>();
  const detectedSet = new Set<number>();

  for (const enemy of enemyShips) {
    const enemyPos = shipPosition(enemy, starsById, planetsById);
    if (!enemyPos) continue;

    let minPlanetDist = Infinity;
    for (const p of ownedPlanetStarPositions) {
      const d = dist(p.x, p.y, enemyPos.x, enemyPos.y);
      if (d < minPlanetDist) minPlanetDist = d;
    }

    let minShipDist = Infinity;
    for (const s of ownShipPositions) {
      const d = dist(s.x, s.y, enemyPos.x, enemyPos.y);
      if (d < minShipDist) minShipDist = d;
    }

    const withinPlanetDetect = minPlanetDist <= detectionRange;
    const withinShipDetect = minShipDist <= shipDetectionRange;
    const withinPlanetSpot = minPlanetDist <= detectionRange * 2;
    const withinShipSpot = minShipDist <= shipDetectionRange * 2;

    if (withinPlanetDetect || withinShipDetect) {
      detected.push(enemy);
      detectedSet.add(enemy.id);
    } else if (withinPlanetSpot || withinShipSpot) {
      spottedSet.add(enemy.id);
    }
  }

  const spotted: ShipSpotted[] = enemyShips
    .filter((s) => spottedSet.has(s.id) && !detectedSet.has(s.id))
    .map((s) => {
      const base: ShipSpotted = {
        id: s.id,
        owner_id: s.owner_id,
        name: s.name,
        location_type: s.location_type,
        location_id: s.location_id,
        star_id: null,
        transit_dest_x: null,
        transit_dest_y: null,
        transit_progress: 0,
        design_name: s.design?.name ?? 'Unknown',
        hull_size: s.design?.hull_size ?? 'unknown',
      };
      if (s.location_type === 'transit' && s.dest_star_id != null) {
        const dest = starsById.get(s.dest_star_id);
        if (dest) {
          base.transit_dest_x = dest.x;
          base.transit_dest_y = dest.y;
          base.transit_progress = s.transit_progress;
        }
      }
      if (s.location_type === 'star') {
        base.star_id = s.location_id;
      } else if (s.location_type === 'planet') {
        const planet = planetsById.get(s.location_id);
        if (planet) base.star_id = planet.star_id;
      }
      return base;
    });

  return { own: ownShips, detected, spotted };
}

/**
 * Determine whether a star location is detectable by a given player.
 * Returns 'detected' (full detail), 'spotted' (limited detail), or 'none'.
 */
export function canDetectStar(
  playerId: number,
  targetStar: Star,
  ownedPlanets: Planet[],
  ownShips: Ship[],
  allStars: Star[],
  allPlanets: Planet[],
  detectionRange: number,
  shipDetectionRange: number,
): 'detected' | 'spotted' | 'none' {
  const starsById = new Map(allStars.map((s) => [s.id, s]));
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));

  const tx = targetStar.x;
  const ty = targetStar.y;

  // Check distance to owned planets
  for (const planet of ownedPlanets) {
    const star = starsById.get(planet.star_id);
    if (!star) continue;
    const d = dist(star.x, star.y, tx, ty);
    if (d <= detectionRange) return 'detected';
  }

  // Check distance to own ships
  for (const ship of ownShips) {
    const pos = shipPosition(ship, starsById, planetsById);
    if (!pos) continue;
    const d = dist(pos.x, pos.y, tx, ty);
    if (d <= shipDetectionRange) return 'detected';
  }

  // Check spotting range (2x)
  for (const planet of ownedPlanets) {
    const star = starsById.get(planet.star_id);
    if (!star) continue;
    const d = dist(star.x, star.y, tx, ty);
    if (d <= detectionRange * 2) return 'spotted';
  }

  for (const ship of ownShips) {
    const pos = shipPosition(ship, starsById, planetsById);
    if (!pos) continue;
    const d = dist(pos.x, pos.y, tx, ty);
    if (d <= shipDetectionRange * 2) return 'spotted';
  }

  return 'none';
}
