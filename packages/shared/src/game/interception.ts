/**
 * FTL interception logic.
 *
 * When a player has researched FTL Interception, armed ships with FTL drive
 * can be ordered to intercept enemy ships in transit. The interceptor jumps
 * to the transit ship's estimated position and a battle is resolved.
 */

import type { Ship, ShipComponent, BattleResult } from '../types/ship.js';
import type { Star } from '../types/star.js';
import { computeShipAttack } from '../config/shipComponents.js';
import { resolveCombatDetailed } from './shipCombat.js';

/**
 * Check if a ship is qualified for interception: has FTL and attack capability.
 */
export function canIntercept(
  ship: Ship,
  componentConfigs: ShipComponent[],
): boolean {
  if (!ship.design) return false;
  if (!ship.design.components.includes('ftl_drive')) return false;
  return computeShipAttack(ship.design.components, componentConfigs) > 0;
}

/**
 * Compute the interpolated map position of a ship in transit.
 * Uses ship.origin_x/y when available (set on redirect) so position is
 * correctly measured from the redirect point rather than the original star.
 */
export function transitShipPosition(
  ship: Ship,
  starsById: Map<number, Star>,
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
 * Compute the map position of the interceptor ship.
 */
export function shipPosition(
  ship: Ship,
  starsById: Map<number, Star>,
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
 * Euclidean distance on the map.
 */
function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Check if an interceptor ship is within detection range of a transit target.
 */
export function isWithinInterceptRange(
  interceptorShip: Ship,
  targetShip: Ship,
  stars: Star[],
  detectionRange: number,
  shipDetectionRange: number,
): boolean {
  const starsById = new Map(stars.map((s) => [s.id, s]));
  const interceptorPos = shipPosition(interceptorShip, starsById);
  const targetPos = transitShipPosition(targetShip, starsById);
  if (!interceptorPos || !targetPos) return false;
  const effectiveRange = detectionRange + shipDetectionRange;
  return dist(interceptorPos.x, interceptorPos.y, targetPos.x, targetPos.y) <= effectiveRange;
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
  interceptorPlayerId: number,
): { battleResult: BattleResult; interceptorShip: Ship; targetShip: Ship; destroyInterceptor: Ship[]; destroyTarget: Ship[] } {
  const targetPos = transitShipPosition(target, starsById);
  if (!targetPos) {
    throw new Error('Cannot intercept: target position unknown');
  }

  const originStar = starsById.get(target.location_id);
  const destStar = target.dest_star_id != null ? starsById.get(target.dest_star_id) : null;
  const interceptStarName = destStar?.name ?? originStar?.name ?? 'Unknown Space';

  // Force target out of transit at its current position — treat as arriving at dest or origin
  const resolvedStarId = destStar?.id ?? target.location_id;
  const updatedTarget: Ship = {
    ...target,
    location_type: 'star',
    location_id: resolvedStarId,
    dest_star_id: null,
    transit_progress: 0,
  };

  // Move interceptor to the intercept point (the target's star)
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
  );

  const destroyInterceptorIds = battleResult.attackerSurvivors.filter((s) => s.hp <= 0).map((s) => s.shipId);
  const destroyTargetIds = battleResult.defenderSurvivors.filter((s) => s.hp <= 0).map((s) => s.shipId);

  return {
    battleResult,
    interceptorShip: updatedInterceptor,
    targetShip: updatedTarget,
    destroyInterceptor: [updatedInterceptor].filter((s) => destroyInterceptorIds.includes(s.id)),
    destroyTarget: [updatedTarget].filter((s) => destroyTargetIds.includes(s.id)),
  };
}
