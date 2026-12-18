import { computeShipAttack } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { enrichShips, loadShipViewContext } from './shipView.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function toggleBlockade(
  currentPlayer: number,
  starId: number,
  active: boolean
): Promise<ServiceResult<{ shipsUpdated: number }>> {
  if (!active) {
    const updated = await ShipsRepo.setBlockadingAtStar(starId, currentPlayer, false);
    return ok({ shipsUpdated: updated });
  }

  const [config, view] = await Promise.all([loadConfigSnapshot(), loadShipViewContext()]);
  const shipsAtStar = enrichShips(
    view.ships.filter(
      (s) => s.owner_id === currentPlayer && s.location_type === 'star' && s.location_id === starId
    ),
    view.designsById,
    view.planetsById
  );
  const armedIds = shipsAtStar
    .filter((s) => computeShipAttack(s.design?.components ?? [], config.componentConfigs) > 0)
    .map((s) => s.id);
  if (armedIds.length === 0) {
    return fail(400, 'No armed ships found at this star to impose a blockade');
  }

  const unarmedIds = shipsAtStar.filter((s) => !armedIds.includes(s.id)).map((s) => s.id);
  let updated = 0;
  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    for (const shipId of armedIds) {
      updated += await ShipsRepo.updateColumn(shipId, 'is_blockading', 1);
    }
    for (const shipId of unarmedIds) {
      await ShipsRepo.updateColumn(shipId, 'is_blockading', 0);
    }
  });

  return ok({ shipsUpdated: updated });
}
