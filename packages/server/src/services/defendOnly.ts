import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { playerHasStarPresence, starExists } from './starAccess.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function setDefendOnly(
  playerId: number,
  starId: number,
  active: boolean
): Promise<ServiceResult<{ starUpdated: number }>> {
  if (!(await starExists(starId))) return fail(404, `Star ${starId} not found`);
  if (!(await playerHasStarPresence(playerId, starId))) {
    return fail(403, `Player ${playerId} has no presence at star ${starId}`);
  }
  const starUpdated = await StarsRepo.toggleDefendOnlyOwner(starId, playerId, active);
  return ok({ starUpdated });
}
