/**
 * FTL interception logic.
 *
 * When a player has researched FTL Interception, armed ships with FTL drive
 * can be ordered to intercept enemy ships in transit. The interceptor jumps
 * to the transit ship's estimated position and a battle is resolved.
 */

import type { Ship, ShipComponent, BattleResult } from '../types/ship.js';
import type { Star } from '../types/star.js';
import { computeShipAttack, designHasFTL } from '../config/shipComponents.js';
import { resolveCombatDetailed } from './shipCombat.js';
import { pointDistance, transitShipPosition } from './shipMovement.js';

/**
 * Check if a ship is qualified for interception: has FTL and attack capability.
 */
export function canIntercept(ship: Ship, componentConfigs: ShipComponent[]): boolean {
  if (!ship.design) return false;
  if (!designHasFTL(ship.design)) return false;
  return computeShipAttack(ship.design.components, componentConfigs) > 0;
}

/** Re-export for consumers that need it */
export { transitShipPosition };

/**
 * Check if an interceptor ship is within detection range of a transit target.
 */
export function isWithinInterceptRange(
  interceptorShip: Ship,
  targetShip: Ship,
  stars: Star[],
  detectionRange: number,
  shipDetectionRange: number
): boolean {
  const starsById = new Map(stars.map((s) => [s.id, s]));
  const interceptorPos = getInterceptorPosition(interceptorShip, starsById);
  const targetPos = transitShipPosition(targetShip, starsById);
  if (!interceptorPos || !targetPos) return false;
  const effectiveRange = detectionRange + shipDetectionRange;
  return (
    pointDistance(interceptorPos.x, interceptorPos.y, targetPos.x, targetPos.y) <= effectiveRange
  );
}

/**
 * Compute the map position of an interceptor ship (at star or in transit).
 */
function getInterceptorPosition(
  ship: Ship,
  starsById: Map<number, Star>
): { x: number; y: number } | null {
  if (ship.location_type === 'star') {
    const star = starsById.get(ship.location_id);
    return star ? { x: star.x, y: star.y } : null;
  }
  if (ship.location_type === 'transit') {
    return transitShipPosition(ship, starsById);
  }
  return null;
}

/**
 * Resolve an interception: bring the interceptor to the target's position,
 * force the target out of transit, and resolve combat.
 *
 * @returns BattleResult with combat details, plus the updated interceptor and
 *   target ship objects ready for DB persistence.
 */
export function resolveInterception(
  interceptor: Ship,
  target: Ship,
  componentConfigs: ShipComponent[],
  starsById: Map<number, Star>,
  targetOwnerName: string,
  interceptorOwnerName: string,
  interceptorPlayerId: number
): {
  battleResult: BattleResult;
  interceptorShip: Ship;
  targetShip: Ship;
  destroyInterceptor: Ship[];
  destroyTarget: Ship[];
} {
  const targetPos = transitShipPosition(target, starsById);
  if (!targetPos) {
    throw new Error('Cannot intercept: target position unknown');
  }

  const originStar = starsById.get(target.location_id);
  const destStar = target.dest_star_id != null ? starsById.get(target.dest_star_id) : null;
  const interceptStarName = destStar?.name ?? originStar?.name ?? 'Unknown Space';

  const resolvedStarId = destStar?.id ?? target.location_id;
  const updatedTarget: Ship = {
    ...target,
    location_type: 'star',
    location_id: resolvedStarId,
    dest_star_id: null,
    transit_progress: 0,
  };

  const updatedInterceptor: Ship = {
    ...interceptor,
    location_type: 'star',
    location_id: resolvedStarId,
    dest_star_id: null,
    transit_progress: 0,
  };

  const battleResult = resolveCombatDetailed(
    [updatedInterceptor],
    [updatedTarget],
    componentConfigs,
    interceptStarName,
    resolvedStarId,
    interceptorPlayerId,
    Math.random,
    true
  );

  const destroyInterceptorIds = battleResult.attackerSurvivors
    .filter((s) => s.hp <= 0)
    .map((s) => s.shipId);
  const destroyTargetIds = battleResult.defenderSurvivors
    .filter((s) => s.hp <= 0)
    .map((s) => s.shipId);

  return {
    battleResult,
    interceptorShip: updatedInterceptor,
    targetShip: updatedTarget,
    destroyInterceptor: [updatedInterceptor].filter((s) => destroyInterceptorIds.includes(s.id)),
    destroyTarget: [updatedTarget].filter((s) => destroyTargetIds.includes(s.id)),
  };
}
