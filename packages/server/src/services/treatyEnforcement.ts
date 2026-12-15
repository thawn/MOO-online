/**
 * Shared helper for breaking a treaty with an opponent.
 * Used by routes that auto-break a NAG+ treaty when the player
 * issues an explicit hostile action (ignore_treaty = true).
 */

import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { canBreakTreaty, getTreatyBreakingPenalty } from '@mooo/shared';

/**
 * Break a treaty with an opponent, applying the standing penalty.
 * Returns the penalty value, or undefined if the treaty doesn't exist
 * or cannot be broken (war).
 */
export async function breakTreatyWithOpponent(
  playerId: number,
  opponentId: number
): Promise<number | undefined> {
  const existingTreaty = await TreatiesRepo.getPlayerTreaty(playerId, opponentId);
  if (!existingTreaty) return undefined;
  if (!canBreakTreaty(existingTreaty.treatyType)) return undefined;

  const penalty = getTreatyBreakingPenalty(existingTreaty.treatyType);

  if (penalty !== 0) {
    await DiplomaticStatesRepo.modifyStanding(playerId, opponentId, penalty);
  }

  await TreatiesRepo.deleteTreaty(playerId, opponentId);
  return penalty;
}
