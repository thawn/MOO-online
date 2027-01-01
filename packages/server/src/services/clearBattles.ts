import { BattleResultsRepo } from '../db/repositories/BattleResultsRepo.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function clearBattlesForPlayer(playerId: number): Promise<ServiceResult> {
  await BattleResultsRepo.clearForPlayer(playerId);
  return ok();
}

export async function clearBattleForPlayer(
  battleId: number,
  currentPlayer: number
): Promise<ServiceResult> {
  const deleted = await BattleResultsRepo.deleteByIdForOwner(battleId, currentPlayer);
  if (deleted === 0) return fail(404, 'Battle not found');
  return ok();
}
