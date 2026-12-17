import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { authorizeShipDeployment } from './treatyEnforcement.js';
import type { TreatyConflict } from './treatyEnforcement.js';
import type { TreatyAuthorization } from '@mooo/shared';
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
  authorization?: TreatyAuthorization
): Promise<ServiceResult<{ queue_item_id: number }> | TreatyConflict> {
  const planetsAtStar = await PlanetsRepo.getByStarId(starId);
  const ownedPlanet = planetsAtStar.find((p) => p.owner_id === playerId);
  if (!ownedPlanet) return fail(403, `No owned planet at star ${starId} for player ${playerId}`);

  // Must have at least one non-repeat, non-trade-goods item to repeat
  const existingItems = await ShipBuildQueueRepo.getByPlanet(ownedPlanet.id);
  const hasRealItem = existingItems.some((item) => !item.is_trade_goods && !item.is_repeat);
  if (!hasRealItem) return fail(400, 'No real queue item to repeat — queue a ship first');

  const nextPosition = Math.max(...existingItems.map((item) => item.position)) + 1;
  const starQueue = await ShipBuildQueueRepo.getByStar(starId, playerId);
  const preceding = starQueue
    .filter((item) => !item.is_trade_goods && item.position <= nextPosition)
    .at(-1);
  if (preceding?.design && !preceding.is_repeat) {
    const components = await GameConfigRepo.getShipComponents();
    const conflict = await authorizeShipDeployment(
      playerId,
      starId,
      preceding.design,
      components,
      authorization
    );
    if (conflict) return conflict;
  }

  const item = await ShipBuildQueueRepo.enqueueRepeat(ownedPlanet.id);
  return ok({ queue_item_id: item.id });
}
