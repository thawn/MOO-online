import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function cancelSends(
  currentPlayer: number,
  type: 'transit' | 'orbit',
  fleetId: number | undefined,
  shipIds: number[] | undefined
): Promise<ServiceResult<{ cancelledCount: number }>> {
  if (type === 'transit') {
    const player = await PlayersRepo.getById(currentPlayer);
    if (!player) return fail(404, `Player ${currentPlayer} not found`);

    let cancelledCount = await ShipsRepo.cancelDispatchedByFleet(fleetId!, currentPlayer);
    if (player.can_redirect_ships === 1) {
      cancelledCount += await ShipsRepo.cancelRegularTransitByFleet(fleetId!, currentPlayer);
    }
    return ok({ cancelledCount });
  }

  const cancelledCount = await ShipsRepo.cancelOrbitsByIds(shipIds!, currentPlayer);
  return ok({ cancelledCount });
}
