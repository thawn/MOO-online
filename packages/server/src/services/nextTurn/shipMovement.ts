import { recordExplorationForAllPlayers } from '../exploration.js';
import { ShipsRepo } from '../../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../../db/repositories/PlanetsRepo.js';
import { loadTreatyMap, treatyKey } from '../treaties.js';
import {
  advanceFTLShip,
  treatyIsNonAggressionOrBetter,
  WARP_FIELD_DISRUPTOR_MIN_DEFENSE,
  WARP_FIELD_DISRUPTOR_RADIUS,
  WARP_FIELD_DISRUPTOR_SLOW_SPEED,
} from '@mooo/shared';
import type { Player, SlowField } from '@mooo/shared';
import type { SharedConfig } from './types.js';

interface DisruptorField {
  x: number;
  y: number;
  ownerId: number;
}

export async function advanceShipMovement(
  players: Player[],
  sharedConfig: SharedConfig
): Promise<void> {
  const playersById = new Map(players.map((p) => [p.id, p]));
  const [allShips, allPlanets, treatyMap] = await Promise.all([
    ShipsRepo.getAll(),
    PlanetsRepo.getAll(),
    loadTreatyMap(),
  ]);

  const disruptorOwners = new Set(
    players.filter((p) => p.warp_field_disruptor === 1).map((p) => p.id)
  );
  const fields: DisruptorField[] = [];
  const seenFields = new Set<string>();
  for (const planet of allPlanets) {
    if (planet.owner_id == null || planet.owner_id === 0) continue;
    if (!disruptorOwners.has(planet.owner_id)) continue;
    if ((planet.defense ?? 0) < WARP_FIELD_DISRUPTOR_MIN_DEFENSE) continue;
    const star = sharedConfig.starsById.get(planet.star_id);
    if (!star) continue;
    const key = `${star.id}:${planet.owner_id}`;
    if (seenFields.has(key)) continue;
    seenFields.add(key);
    fields.push({ x: star.x, y: star.y, ownerId: planet.owner_id });
  }

  for (const ship of allShips) {
    if (ship.location_type !== 'transit') continue;
    const originStar = sharedConfig.starsById.get(ship.location_id);
    const destStar =
      ship.dest_star_id != null ? sharedConfig.starsById.get(ship.dest_star_id) : null;
    if (!originStar || !destStar) continue;

    const owner = playersById.get(ship.owner_id);
    const ftlSpeed = owner?.ftl_speed ?? 0.01;
    const slowFields: SlowField[] = [];
    for (const field of fields) {
      if (field.ownerId === ship.owner_id) continue;
      const treaty = treatyMap.get(treatyKey(ship.owner_id, field.ownerId));
      if (treatyIsNonAggressionOrBetter(treaty)) continue;
      slowFields.push({
        x: field.x,
        y: field.y,
        radius: WARP_FIELD_DISRUPTOR_RADIUS,
        slowSpeed: WARP_FIELD_DISRUPTOR_SLOW_SPEED,
      });
    }

    const updated = advanceFTLShip(ship, originStar, destStar, ftlSpeed, slowFields);
    if (
      updated.location_id !== ship.location_id ||
      updated.location_type !== ship.location_type ||
      updated.transit_progress !== ship.transit_progress
    ) {
      await ShipsRepo.update(updated);
    }
  }

  await ShipsRepo.clearBlockadingForTransit();
  await recordExplorationForAllPlayers(players.map((p) => p.id));
}
