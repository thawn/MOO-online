import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function reorderBuildQueue(
  currentPlayer: number,
  starId: number,
  orderedIds: number[]
): Promise<ServiceResult> {
  const planetsAtStar = await PlanetsRepo.getByStarId(starId);
  if (!planetsAtStar.some((planet) => planet.owner_id === currentPlayer)) {
    return fail(403, 'Not authorized to modify this build queue');
  }

  const currentQueue = await ShipBuildQueueRepo.getByStar(starId, currentPlayer);
  const currentIds = new Set(currentQueue.map((item) => item.id));
  const orderedSet = new Set(orderedIds);
  if (
    orderedIds.length !== currentQueue.length ||
    ![...orderedSet].every((id) => currentIds.has(id))
  ) {
    return fail(400, 'ordered_ids must contain exactly the current queue item IDs');
  }

  await ShipBuildQueueRepo.setPositions(orderedIds);
  return ok();
}
