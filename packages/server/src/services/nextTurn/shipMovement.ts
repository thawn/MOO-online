import { recordExplorationForAllPlayers } from '../exploration.js';
import { ShipsRepo } from '../../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../../db/repositories/PlanetsRepo.js';
import { loadTreatyMap } from '../treaties.js';
import { buildWarpDisruptorFields, makeFieldProtectionChecker } from '../warpFields.js';
import { advanceFTLShip, getActiveWarpFields } from '@mooo/shared';
import type { Player } from '@mooo/shared';
import type { SharedConfig } from './types.js';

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

  const fields = buildWarpDisruptorFields(players, allPlanets, sharedConfig.starsById);

  for (const ship of allShips) {
    if (ship.location_type !== 'transit') continue;
    const originStar = sharedConfig.starsById.get(ship.location_id);
    const destStar =
      ship.dest_star_id != null ? sharedConfig.starsById.get(ship.dest_star_id) : null;
    if (!originStar || !destStar) continue;

    const owner = playersById.get(ship.owner_id);
    const ftlSpeed = owner?.ftl_speed ?? 0.01;
    const slowFields = getActiveWarpFields(fields, {
      shipOwnerId: ship.owner_id,
      hasDeepWarpBubble: owner?.deep_warp_bubble === 1,
      destinationStarId: ship.dest_star_id,
      isProtected: makeFieldProtectionChecker(ship.owner_id, treatyMap),
    });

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
