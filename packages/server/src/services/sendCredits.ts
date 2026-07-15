import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { standingDeltaFromCredits } from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';

export async function sendCredits(
  currentPlayer: number,
  opponentId: number,
  amount: number
): Promise<ServiceResult<{ creditsRemaining: number; standingDelta: number }>> {
  if (!Number.isInteger(amount) || amount <= 0) {
    return fail(400, 'Amount must be a positive integer');
  }

  const player = await PlayersRepo.getById(currentPlayer);
  if (!player) {
    return fail(404, 'Player not found');
  }

  const opponent = await PlayersRepo.getById(opponentId);
  if (!opponent) {
    return fail(404, 'Opponent not found');
  }

  if (opponent.status !== 'active') {
    return fail(400, 'Cannot send credits to a defeated player');
  }

  const maxAllowable = Math.max(10, Math.floor((player.credits ?? 0) * 0.1));
  if (amount > maxAllowable) {
    return fail(400, `Maximum transfer is ${maxAllowable} credits (10% of your balance)`);
  }

  if ((player.credits ?? 0) < amount) {
    return fail(
      400,
      `Insufficient credits: need ${amount}, have ${(player.credits ?? 0).toFixed(1)}`
    );
  }

  // Deduct from sender
  await PlayersRepo.updateColumnForOwner(
    currentPlayer,
    currentPlayer,
    'credits',
    (player.credits ?? 0) - amount
  );

  // Add to recipient
  await PlayersRepo.updateColumnForOwner(
    opponentId,
    opponentId,
    'credits',
    (opponent.credits ?? 0) + amount
  );

  // Update standing
  const delta = standingDeltaFromCredits(amount);
  await DiplomaticStatesRepo.modifyStanding(currentPlayer, opponentId, delta);

  const creditsRemaining = (player.credits ?? 0) - amount;
  return ok({ creditsRemaining, standingDelta: delta });
}
