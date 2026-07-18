import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TributesRepo } from '../db/repositories/TributesRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { computeTributeBreakPenalty } from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';

export async function breakTribute(
  currentPlayer: number,
  opponentId: number
): Promise<ServiceResult<{ penalty: number }>> {
  const tribute = await TributesRepo.get(currentPlayer, opponentId);
  if (!tribute) {
    return fail(400, 'No active tribute agreement with this player');
  }
  const opponent = await PlayersRepo.getById(opponentId);
  if (!opponent || opponent.status !== 'active') {
    return fail(400, 'Cannot break tribute: opponent is no longer active');
  }

  // Compute penalty: negative, twice the standing gained so far
  const penalty = computeTributeBreakPenalty(tribute.standingAppliedSoFar);

  // Apply penalty to payer's standing with recipient
  if (penalty !== 0) {
    await DiplomaticStatesRepo.modifyStanding(currentPlayer, opponentId, penalty);
  }

  // Remove tribute record
  await TributesRepo.delete(currentPlayer, opponentId);

  return ok({ penalty });
}
