import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

/**
 * Enqueue a repeat item at a star system's build queue.
 * The repeat is placed at the end of the queue for the first owned planet.
 * It will dynamically clone whatever item is directly before it.
 */
export async function repeatQueueItem(
  playerId: number,
  starId: number,
): Promise<ServiceResult<{ queue_item_id: number }>> {
  const planetsAtStar = await PlanetsRepo.getByStarId(starId);
  const ownedPlanet = planetsAtStar.find((p) => p.owner_id === playerId);
  if (!ownedPlanet)
    return fail(403, `No owned planet at star ${starId} for player ${playerId}`);

  // Must have at least one non-repeat, non-trade-goods item to repeat
  const existingItems = await ShipBuildQueueRepo.getByPlanet(ownedPlanet.id);
  const hasRealItem = existingItems.some(
    (item) => !item.is_trade_goods && !item.is_repeat,
  );
  if (!hasRealItem)
    return fail(400, 'No real queue item to repeat — queue a ship first');

  const item = await ShipBuildQueueRepo.enqueueRepeat(ownedPlanet.id);
  return ok({ queue_item_id: item.id });
}
