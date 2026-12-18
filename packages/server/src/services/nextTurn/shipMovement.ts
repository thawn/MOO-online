import { recordExplorationForAllPlayers } from '../exploration.js';
import { ShipsRepo } from '../../db/repositories/ShipsRepo.js';
import { advanceFTLShip } from '@mooo/shared';
import type { Player } from '@mooo/shared';
import type { SharedConfig } from './types.js';

/**
 * Advance FTL transit for all ships. Clear blockading flags for ships in transit.
 */
export async function advanceShipMovement(
  players: Player[],
  sharedConfig: SharedConfig
): Promise<void> {
  const playersById = new Map(players.map((p) => [p.id, p]));
  const allShips = await ShipsRepo.getAll();

  for (const ship of allShips) {
    if (ship.location_type !== 'transit') continue;
    const originStar = sharedConfig.starsById.get(ship.location_id);
    const destStar =
      ship.dest_star_id != null ? sharedConfig.starsById.get(ship.dest_star_id) : null;
    if (!originStar || !destStar) continue;

    const owner = playersById.get(ship.owner_id);
    const ftlSpeed = owner?.ftl_speed ?? 0.01;
    const updated = advanceFTLShip(ship, originStar, destStar, ftlSpeed);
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
