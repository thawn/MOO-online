/**
 * Ship movement: advance a ship's position each turn.
 *
 * - Intra-star travel (planet→planet within the same star): always 1 turn.
 * - Inter-star FTL travel: speed is a per-player/species property in map units/turn.
 *   Progress advances by speed / distance each turn.
 *   When progress >= 1.0, the ship arrives at dest_star_id.
 *
 * Pure functions — no side effects.
 */

import type { Ship } from '../types/ship.js';
import type { Star } from '../types/star.js';
import type { Planet } from '../types/planet.js';

/**
 * Compute Euclidean distance between two points on the 0–1 map.
 */
export function pointDistance(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Compute Euclidean distance between two stars on the 0–1 map.
 */
export function starDistance(a: Star, b: Star): number {
  return pointDistance(a.x, a.y, b.x, b.y);
}

/**
 * Compute the map position of a ship.
 * In-transit ships use origin_x/origin_y (set on redirect) so position is
 * correct after mid-flight redirects. At-star and at-planet ships resolve
 * to the star's coordinates.
 */
export function shipPosition(
  ship: Ship,
  starsById: Map<number, Star>,
  planetsById: Map<number, Planet>
): { x: number; y: number } | null {
  if (ship.location_type === 'transit') {
    const originStar = starsById.get(ship.location_id);
    const dest = ship.dest_star_id != null ? starsById.get(ship.dest_star_id) : null;
    if (!dest) return null;
    const ox = ship.origin_x ?? originStar?.x;
    const oy = ship.origin_y ?? originStar?.y;
    if (ox == null || oy == null) return null;
    return {
      x: ox + (dest.x - ox) * ship.transit_progress,
      y: oy + (dest.y - oy) * ship.transit_progress,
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
 * Compute the interpolated map position of a ship in transit.
 * Uses ship.origin_x/y when available (set on redirect) so position is
 * correctly measured from the redirect point rather than the original star.
 */
export function transitShipPosition(
  ship: Ship,
  starsById: Map<number, Star>
): { x: number; y: number } | null {
  if (ship.location_type !== 'transit') return null;
  const originStar = starsById.get(ship.location_id);
  const dest = ship.dest_star_id != null ? starsById.get(ship.dest_star_id) : null;
  if (!dest) return null;
  const ox = ship.origin_x ?? originStar?.x;
  const oy = ship.origin_y ?? originStar?.y;
  if (ox == null || oy == null) return null;
  return {
    x: ox + (dest.x - ox) * ship.transit_progress,
    y: oy + (dest.y - oy) * ship.transit_progress,
  };
}

/**
 * Estimate the number of turns remaining for a detected in-transit ship
 * to reach its destination.
 *
 * Uses the ship's stored origin point (origin_x/origin_y) when available so
 * that ETA after a mid-flight redirect is measured from the redirect position.
 *
 * @param ship      Ship currently in transit (must have transit_progress).
 * @param originStar  The star recorded as origin (used as coord fallback when origin_x/y are null).
 * @param destStar    The destination star.
 * @param ftlSpeed    FTL speed of the ship's owner (species property).
 * @returns Estimated turns remaining (>= 1), or null if inputs are invalid.
 */
export function estimateEtaTurns(
  ship: Ship,
  originStar: Star,
  destStar: Star,
  ftlSpeed: number
): number | null {
  if (ship.location_type !== 'transit' || ftlSpeed <= 0) return null;
  const ox = ship.origin_x ?? originStar.x;
  const oy = ship.origin_y ?? originStar.y;
  const dx = destStar.x - ox;
  const dy = destStar.y - oy;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist <= 0) return null;
  const remainingProgress = Math.max(0, 1 - ship.transit_progress);
  const progressPerTurn = ftlSpeed / dist;
  if (progressPerTurn <= 0) return null;
  const turns = remainingProgress / progressPerTurn;
  return Math.max(1, Math.ceil(turns));
}

/**
 * Advance a ship in FTL transit by one turn.
 *
 * Distance is measured from the ship's stored origin point (origin_x/origin_y),
 * which is set to the departure star's position when first dispatched and updated
 * to the ship's interpolated map position when redirected mid-flight.
 *
 * @param ship  Ship currently in transit (location_type = 'transit').
 * @param originStar  The star recorded as origin (used as fallback when origin_x/y are null).
 * @param destStar    The destination star.
 * @param ftlSpeed    FTL speed in map units per turn (player/species property).
 * @returns Updated ship. If transit_progress >= 1.0, ship arrives at destStar.
 */
export function advanceFTLShip(
  ship: Ship,
  originStar: Star,
  destStar: Star,
  ftlSpeed: number
): Ship {
  const ox = ship.origin_x ?? originStar.x;
  const oy = ship.origin_y ?? originStar.y;
  const dx = destStar.x - ox;
  const dy = destStar.y - oy;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const progressPerTurn = dist > 0 ? ftlSpeed / dist : 1.0;
  const newProgress = ship.transit_progress + progressPerTurn;

  if (newProgress >= 1.0) {
    // Arrived at destination star
    return {
      ...ship,
      location_type: 'star',
      location_id: destStar.id,
      dest_star_id: null,
      transit_progress: 0,
      is_retreating: false,
    };
  }

  return {
    ...ship,
    transit_progress: newProgress,
  };
}

/**
 * Order a ship to begin FTL transit to a destination star.
 * Sets location_type to 'transit', origin is the current star (location_id).
 * Stores the star's map coordinates as the origin point for travel-time calculation.
 *
 * @param ship          Ship currently at a star (location_type = 'star').
 * @param destStarId    Destination star id.
 * @param originStar    The star the ship is departing from (used to store origin coords).
 * @returns Updated ship in transit state, ready for next-turn movement.
 */
export function startFTLTransit(ship: Ship, destStarId: number, originStar: Star): Ship {
  if (ship.location_type !== 'star') {
    throw new Error('Ship must be at a star to start FTL transit');
  }
  return {
    ...ship,
    location_type: 'transit',
    dest_star_id: destStarId,
    transit_progress: 0,
    origin_x: originStar.x,
    origin_y: originStar.y,
  };
}

/**
 * Move a ship to a planet within the same star system (always 1 turn).
 * The ship arrives immediately — intra-star movement resolves in the same turn.
 *
 * @param ship        Ship at a star or planet.
 * @param planetId    Target planet id (must be in the same star system).
 * @returns Updated ship at the planet.
 */
export function moveShipToPlanet(ship: Ship, planetId: number): Ship {
  return {
    ...ship,
    location_type: 'planet',
    location_id: planetId,
    dest_star_id: null,
    transit_progress: 0,
  };
}

/**
 * Move a ship from a planet to its star (always 1 turn).
 *
 * @param ship    Ship currently at a planet.
 * @param starId  The star id of the system.
 * @returns Updated ship at the star.
 */
export function moveShipToStar(ship: Ship, starId: number): Ship {
  return {
    ...ship,
    location_type: 'star',
    location_id: starId,
    dest_star_id: null,
    transit_progress: 0,
  };
}

/**
 * Redirect a ship already in FTL transit to a new destination star.
 * The ship's current interpolated map position becomes the new origin,
 * so travel time is measured from where the redirect occurred — not from
 * the original departure star.
 *
 * @param ship            Ship currently in transit.
 * @param originStar      The star stored as origin (used as coord fallback when origin_x/y are null).
 * @param currentDestStar The star the ship was heading toward before the redirect.
 * @param newDestStarId   New destination star id.
 * @returns Updated ship still in transit but targeting the new star, with origin set to current position.
 */
export function redirectFTLTransit(
  ship: Ship,
  originStar: Star,
  currentDestStar: Star,
  newDestStarId: number
): Ship {
  if (ship.location_type !== 'transit') {
    throw new Error('Ship must be in transit to redirect');
  }
  const ox = ship.origin_x ?? originStar.x;
  const oy = ship.origin_y ?? originStar.y;
  const curX = ox + ship.transit_progress * (currentDestStar.x - ox);
  const curY = oy + ship.transit_progress * (currentDestStar.y - oy);
  return {
    ...ship,
    dest_star_id: newDestStarId,
    transit_progress: 0,
    origin_x: curX,
    origin_y: curY,
  };
}

/**
 * Compute which stars are reachable from the player's owned star systems
 * within the given maximum range.
 *
 * A star is reachable if its distance to the nearest owned star is <= maxRange.
 * Stars in `excludedStarIds` are treated as if they are not owned and therefore
 * cannot serve as departure points — used for enemy-blockaded systems.
 *
 * @param allStars            All star systems in the galaxy.
 * @param ownedStarIds        Star IDs the player owns at least one planet in.
 * @param maxRange            Maximum travel range in map units (0–1 space).
 * @param excludedStarIds     Star IDs to exclude from the owned base set (e.g., enemy-blockaded).
 * @returns                   Set of star IDs that are within range.
 */
export function computeReachableStars(
  allStars: Star[],
  ownedStarIds: number[],
  maxRange: number,
  excludedStarIds?: Set<number>
): Set<number> {
  const exclusionSet = excludedStarIds ?? new Set<number>();
  const effectiveOwned = ownedStarIds.filter((id) => !exclusionSet.has(id));
  if (effectiveOwned.length === 0) return new Set<number>();

  const ownedById = new Map(
    effectiveOwned.map((id) => {
      const star = allStars.find((s) => s.id === id);
      return [id, star];
    })
  );

  const reachable = new Set<number>();

  for (const star of allStars) {
    for (const ownedStar of ownedById.values()) {
      if (ownedStar && starDistance(star, ownedStar) <= maxRange) {
        reachable.add(star.id);
        break;
      }
    }
  }

  return reachable;
}
