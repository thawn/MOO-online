import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function removeBuildQueueItem(
  currentPlayer: number,
  queueItemId: number
): Promise<ServiceResult> {
  const item = await ShipBuildQueueRepo.getById(queueItemId);
  if (!item) return fail(404, `Queue item ${queueItemId} not found`);

  const planet = await PlanetsRepo.getById(item.planet_id);
  if (!planet || planet.owner_id !== currentPlayer) {
    return fail(403, 'Not authorized to modify this build queue');
  }

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    await ShipBuildQueueRepo.deleteById(queueItemId);
    const remaining = await ShipBuildQueueRepo.getByPlanet(item.planet_id);
    if (remaining.length > 0) {
      await ShipBuildQueueRepo.setPositions(remaining.map((r) => r.id));
    }
  });

  return ok();
}
