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

/**
 * Compute Euclidean distance between two stars on the 0–1 map.
 */
export function starDistance(a: Star, b: Star): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Estimate the number of turns remaining for a detected in-transit ship
 * to reach its destination.
 *
 * @param ship      Ship currently in transit (must have transit_progress).
 * @param originStar  The star the ship departed from.
 * @param destStar    The destination star.
 * @param ftlSpeed    FTL speed of the ship's owner (species property).
 * @returns Estimated turns remaining (>= 1), or null if inputs are invalid.
 */
export function estimateEtaTurns(
  ship: Ship,
  originStar: Star,
  destStar: Star,
  ftlSpeed: number,
): number | null {
  if (ship.location_type !== 'transit' || ftlSpeed <= 0) return null;
  const dist = starDistance(originStar, destStar);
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
 * @param ship  Ship currently in transit (location_type = 'transit').
 * @param originStar  The star the ship departed from.
 * @param destStar    The destination star.
 * @param ftlSpeed    FTL speed in map units per turn (player/species property).
 * @returns Updated ship. If transit_progress >= 1.0, ship arrives at destStar.
 */
export function advanceFTLShip(ship: Ship, originStar: Star, destStar: Star, ftlSpeed: number): Ship {
  const dist = starDistance(originStar, destStar);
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
 *
 * @param ship          Ship currently at a star (location_type = 'star').
 * @param destStarId    Destination star id.
 * @returns Updated ship in transit state, ready for next-turn movement.
 */
export function startFTLTransit(ship: Ship, destStarId: number): Ship {
  if (ship.location_type !== 'star') {
    throw new Error('Ship must be at a star to start FTL transit');
  }
  return {
    ...ship,
    location_type: 'transit',
    dest_star_id: destStarId,
    transit_progress: 0,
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
 * Transit progress resets to 0 relative to the new route.
 *
 * @param ship         Ship currently in transit.
 * @param newDestStarId New destination star id.
 * @returns Updated ship still in transit but targeting the new star.
 */
export function redirectFTLTransit(ship: Ship, newDestStarId: number): Ship {
  if (ship.location_type !== 'transit') {
    throw new Error('Ship must be in transit to redirect');
  }
  return {
    ...ship,
    dest_star_id: newDestStarId,
    transit_progress: 0,
  };
}

/**
 * Compute which stars are reachable from the player's owned star systems
 * within the given maximum range.
 *
 * A star is reachable if its distance to the nearest owned star is <= maxRange.
 *
 * @param allStars       All star systems in the galaxy.
 * @param ownedStarIds   Star IDs the player owns at least one planet in.
 * @param maxRange       Maximum travel range in map units (0–1 space).
 * @returns              Set of star IDs that are within range.
 */
export function computeReachableStars(
  allStars: Star[],
  ownedStarIds: number[],
  maxRange: number,
): Set<number> {
  if (ownedStarIds.length === 0) return new Set<number>();

  const ownedById = new Map(ownedStarIds.map((id) => {
    const star = allStars.find((s) => s.id === id);
    return [id, star];
  }));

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
