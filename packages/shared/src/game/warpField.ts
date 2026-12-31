import type { Ship } from '../types/ship.js';
import type { Star } from '../types/star.js';
import { pointDistance, type SlowField } from './shipMovement.js';

export interface WarpDisruptorField extends SlowField {
  starId: number;
  ownerId: number;
}

export interface WarpFieldQuery {
  shipOwnerId: number;
  hasDeepWarpBubble: boolean;
  destinationStarId: number | null;
  isProtected: (fieldOwnerId: number) => boolean;
}

export interface ShipWarpStatus {
  disrupted: boolean;
  deepWarpBubbleActive: boolean;
  redirectBlocked: boolean;
}

export function isWarpFieldActiveForShip(
  field: WarpDisruptorField,
  query: WarpFieldQuery
): boolean {
  if (field.ownerId === query.shipOwnerId) return false;
  if (query.isProtected(field.ownerId)) return false;
  if (query.hasDeepWarpBubble) return field.starId === query.destinationStarId;
  return true;
}

export function getActiveWarpFields(
  fields: WarpDisruptorField[],
  query: WarpFieldQuery
): WarpDisruptorField[] {
  return fields.filter((field) => isWarpFieldActiveForShip(field, query));
}

export function isTransitShipInsideField(
  ship: Ship,
  originStar: Star,
  destStar: Star,
  field: WarpDisruptorField
): boolean {
  if (ship.location_type !== 'transit') return false;
  const ox = ship.origin_x ?? originStar.x;
  const oy = ship.origin_y ?? originStar.y;
  const t = ship.transit_progress;
  const x = ox + (destStar.x - ox) * t;
  const y = oy + (destStar.y - oy) * t;
  return pointDistance(x, y, field.x, field.y) <= field.radius;
}

export function computeShipWarpStatus(
  ship: Ship,
  originStar: Star,
  destStar: Star,
  fields: WarpDisruptorField[],
  query: Pick<WarpFieldQuery, 'hasDeepWarpBubble' | 'isProtected'>
): ShipWarpStatus {
  if (ship.location_type !== 'transit') {
    return { disrupted: false, deepWarpBubbleActive: false, redirectBlocked: false };
  }

  const shipOwnerId = ship.owner_id;
  const dangerousFields = fields.filter(
    (field) => field.ownerId !== shipOwnerId && !query.isProtected(field.ownerId)
  );
  const activeFields = dangerousFields.filter(
    (field) => !query.hasDeepWarpBubble || field.starId === ship.dest_star_id
  );
  const negatedFields = query.hasDeepWarpBubble
    ? dangerousFields.filter((field) => field.starId !== ship.dest_star_id)
    : [];

  const disrupted = activeFields.some((field) =>
    isTransitShipInsideField(ship, originStar, destStar, field)
  );
  const deepWarpBubbleActive =
    query.hasDeepWarpBubble &&
    negatedFields.some((field) => isTransitShipInsideField(ship, originStar, destStar, field));

  return {
    disrupted,
    deepWarpBubbleActive,
    redirectBlocked: query.hasDeepWarpBubble && disrupted,
  };
}
