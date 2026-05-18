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
 * The ship keeps its current transit progress (from the origin) but now
 * aims for a different destination; transit_progress resets to 0 relative
 * to the new route.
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
