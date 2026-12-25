import { computeCreditsNeededForQueueItem } from '@mooo/shared';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function allocateCredits(
  currentPlayer: number,
  queueItemId: number
): Promise<ServiceResult<{ creditsNeeded: number; creditsRemaining: number }>> {
  const item = await ShipBuildQueueRepo.getById(queueItemId);
  if (!item) return fail(404, 'Queue item not found');
  const planet = await PlanetsRepo.getById(item.planet_id);
  if (!planet || planet.owner_id !== currentPlayer) {
    return fail(403, 'Queue item not owned by current player');
  }
  if (item.is_trade_goods) return fail(400, 'Cannot buy a trade goods');

  const design = await ShipDesignsRepo.getById(item.design_id);
  if (!design) return fail(404, 'Ship design not found');
  const config = await loadConfigSnapshot();
  const creditsNeeded = computeCreditsNeededForQueueItem(
    item,
    design,
    config.hullConfigs,
    config.componentConfigs
  );
  if (creditsNeeded <= 0) return fail(400, 'Ship build is already complete or bought');
  let creditsRemaining = 0;
  const spend = await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    const result = await PlayersRepo.trySpendCredits(currentPlayer, creditsNeeded);
    if (!result.ok) return result;
    await ShipBuildQueueRepo.updateCreditsAllocated(queueItemId, creditsNeeded);
    return result;
  });
  if (!spend.ok) {
    return fail(
      400,
      `Insufficient credits: need ${creditsNeeded}, have ${spend.credits.toFixed(1)}`
    );
  }
  creditsRemaining = spend.credits;
  return ok({ creditsNeeded, creditsRemaining });
}
