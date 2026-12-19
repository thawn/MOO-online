import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { canBreakTreaty, getTreatyBreakingPenalty } from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';
import { loadDiplomaticPair } from './diplomacyGuards.js';

export async function breakTreaty(
  currentPlayerId: number,
  opponentId: number,
  treatyType?: 'trade'
): Promise<ServiceResult<{ penalty: number }>> {
  const pair = await loadDiplomaticPair(currentPlayerId, opponentId, {
    selfMessage: 'Cannot break a treaty with yourself',
  });
  if (!pair.ok) return pair;

  const existingTreaty = await TreatiesRepo.getPlayerTreaty(currentPlayerId, opponentId);
  if (!existingTreaty) {
    return fail(400, 'No active treaty with this player');
  }

  if (treatyType === 'trade') {
    if (!existingTreaty.tradeActive) return fail(400, 'No active trade agreement');
  }

  const breakingType = treatyType ?? existingTreaty.treatyType;
  if (!canBreakTreaty(breakingType)) {
    return fail(400, 'War treaty cannot be broken. Offer a ceasefire or peace instead.');
  }

  const penalty = getTreatyBreakingPenalty(breakingType);

  // Apply breaking penalty to breaker's standing toward opponent
  if (penalty !== 0) {
    await DiplomaticStatesRepo.modifyStanding(currentPlayerId, opponentId, penalty);
  }

  // Delete the treaty
  if (treatyType === 'trade') {
    await TreatiesRepo.deleteTrade(currentPlayerId, opponentId);
  } else {
    await TreatiesRepo.deleteTreaty(currentPlayerId, opponentId);
  }

  return ok({ penalty });
}
