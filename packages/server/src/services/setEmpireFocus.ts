import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

/**
 * Set the empire focus for the given player.
 */
export async function setEmpireFocus(
  playerId: number,
  empireFocus: string
): Promise<ServiceResult> {
  const affected = await PlayersRepo.updateColumnForOwner(
    playerId,
    playerId,
    'empire_focus',
    empireFocus
  );
  if (affected === 0) return fail(404, `Player ${playerId} not found`);
  return ok();
}
