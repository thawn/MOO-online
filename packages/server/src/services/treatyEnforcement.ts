/**
 * Shared helper for breaking a treaty with an opponent.
 * Used by routes that auto-break a NAG+ treaty when the player
 * issues an explicit hostile action (ignore_treaty = true).
 */

import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { canBreakTreaty, getTreatyBreakingPenalty, treatyAllowsCombat } from '@mooo/shared';

export async function protectedOwnersAtStar(playerId: number, starId: number): Promise<number[]> {
  const planets = await PlanetsRepo.getByStarId(starId);
  const owners = [
    ...new Set(
      planets.map((p) => p.owner_id).filter((id): id is number => id != null && id !== playerId)
    ),
  ];
  const treaties = await Promise.all(
    owners.map((id) => TreatiesRepo.getPlayerTreaty(playerId, id))
  );
  return owners.filter((_, i) => treaties[i] && !treatyAllowsCombat(treaties[i]!.treatyType));
}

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
