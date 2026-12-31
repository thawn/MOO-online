import {
  WARP_FIELD_DISRUPTOR_MIN_DEFENSE,
  WARP_FIELD_DISRUPTOR_RADIUS,
  WARP_FIELD_DISRUPTOR_SLOW_SPEED,
  treatyIsNonAggressionOrBetter,
} from '@mooo/shared';
import type { Planet, Player, Star, WarpDisruptorField } from '@mooo/shared';
import { treatyKey, type TreatyMap } from './treaties.js';

export function buildWarpDisruptorFields(
  players: Player[],
  planets: Planet[],
  starsById: Map<number, Star>
): WarpDisruptorField[] {
  const disruptorOwners = new Set(
    players.filter((p) => p.warp_field_disruptor === 1).map((p) => p.id)
  );
  const fields: WarpDisruptorField[] = [];
  const seen = new Set<string>();
  for (const planet of planets) {
    if (planet.owner_id == null || planet.owner_id === 0) continue;
    if (!disruptorOwners.has(planet.owner_id)) continue;
    if ((planet.defense ?? 0) < WARP_FIELD_DISRUPTOR_MIN_DEFENSE) continue;
    const star = starsById.get(planet.star_id);
    if (!star) continue;
    const key = `${star.id}:${planet.owner_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    fields.push({
      starId: star.id,
      x: star.x,
      y: star.y,
      ownerId: planet.owner_id,
      radius: WARP_FIELD_DISRUPTOR_RADIUS,
      slowSpeed: WARP_FIELD_DISRUPTOR_SLOW_SPEED,
    });
  }
  return fields;
}

export function makeFieldProtectionChecker(
  shipOwnerId: number,
  treatyMap: TreatyMap
): (fieldOwnerId: number) => boolean {
  return (fieldOwnerId) =>
    treatyIsNonAggressionOrBetter(treatyMap.get(treatyKey(shipOwnerId, fieldOwnerId)));
}
