import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function buildTradeGoods(
  currentPlayer: number,
  starId: number
): Promise<ServiceResult<{ queue_item_id: number }>> {
  const planetsAtStar = await PlanetsRepo.getByStarId(starId);
  const ownedPlanet = planetsAtStar.find((p) => p.owner_id === currentPlayer);
  if (!ownedPlanet) {
    return fail(403, `No owned planet at star ${starId} for player ${currentPlayer}`);
  }

  if (await ShipBuildQueueRepo.hasTradeGoods(starId, currentPlayer)) {
    return fail(400, 'Trade goods already exist at this star system');
  }

  const item = await ShipBuildQueueRepo.enqueueTradeGoods(ownedPlanet.id);
  return ok({ queue_item_id: item.id });
}
