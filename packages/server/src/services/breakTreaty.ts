import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { canBreakTreaty, getTreatyBreakingPenalty, type TreatyType } from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';
import { loadDiplomaticPair } from './diplomacyGuards.js';

export async function breakTreaty(
  currentPlayerId: number,
  opponentId: number,
  treatyType: TreatyType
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
    if (!existingTreaty.tradeActive && existingTreaty.treatyType !== 'trade') {
      return fail(400, 'No active trade agreement');
    }
  } else if (treatyType === 'joint_research') {
    if (!existingTreaty.jointResearchActive && existingTreaty.treatyType !== 'joint_research') {
      return fail(400, 'No active joint research agreement');
    }
  } else if (existingTreaty.treatyType !== treatyType) {
    return fail(400, `No active ${treatyType} treaty`);
  }

  if (!canBreakTreaty(treatyType)) {
    return fail(400, 'War treaty cannot be broken. Offer a ceasefire or peace instead.');
  }

  const penalty = getTreatyBreakingPenalty(treatyType);

  // Apply breaking penalty to breaker's standing toward opponent
  if (penalty !== 0) {
    await DiplomaticStatesRepo.modifyStanding(currentPlayerId, opponentId, penalty);
  }

  // Delete only the requested agreement
  if (treatyType === 'trade') {
    await TreatiesRepo.deleteTrade(currentPlayerId, opponentId);
  } else if (treatyType === 'joint_research') {
    await TreatiesRepo.deleteJointResearch(currentPlayerId, opponentId);
  } else {
    await TreatiesRepo.deleteTreaty(currentPlayerId, opponentId);
  }

  return ok({ penalty });
}
