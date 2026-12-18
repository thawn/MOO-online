import { computeShipCost, SCRAP_REFUND_RATE } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function scrapShip(
  currentPlayer: number,
  shipId: number
): Promise<ServiceResult<{ creditRefund: number }>> {
  const ship = await ShipsRepo.getById(shipId);
  if (!ship) return fail(404, `Ship ${shipId} not found`);
  if (ship.owner_id !== currentPlayer) {
    return fail(403, `Ship ${shipId} is not owned by player ${currentPlayer}`);
  }

  let creditRefund = 0;
  if (ship.design_id) {
    const design = await ShipDesignsRepo.getById(ship.design_id);
    if (design) {
      const config = await loadConfigSnapshot();
      const cost = computeShipCost(
        design.hull_size,
        design.components,
        config.hullConfigs,
        config.componentConfigs
      );
      creditRefund = Math.round(cost * SCRAP_REFUND_RATE * 100) / 100;
    }
  }

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    await ShipsRepo.deleteById(shipId);
    if (creditRefund > 0) {
      await PlayersRepo.adjustCredits(currentPlayer, creditRefund);
    }
  });

  return ok({ creditRefund });
}
