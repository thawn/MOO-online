import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { standingDeltaFromCredits } from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';
import { loadDiplomaticPair } from './diplomacyGuards.js';
import { computeOpponentIncome } from './playerStats.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';

export async function sendCredits(
  currentPlayer: number,
  opponentId: number,
  amount: number
): Promise<ServiceResult<{ creditsRemaining: number; standingDelta: number }>> {
  if (!Number.isInteger(amount) || amount <= 0) {
    return fail(400, 'Amount must be a positive integer');
  }

  const pair = await loadDiplomaticPair(currentPlayer, opponentId, {
    requireActiveOpponent: true,
    requireDiplomacy: true,
    selfMessage: 'Cannot send credits to yourself',
    inactiveOpponentMessage: 'Cannot send credits to a defeated player',
  });
  if (!pair.ok) return pair;
  const { player, opponent } = pair.data;

  const maxAllowable = Math.floor(player.credits ?? 0);
  if (amount > maxAllowable) {
    return fail(400, `Maximum transfer is ${maxAllowable} credits (your full balance)`);
  }

  const opponentIncome = await computeOpponentIncome(opponentId, opponent);
  const delta = standingDeltaFromCredits(amount, opponentIncome);
  const spend = await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    const result = await PlayersRepo.trySpendCredits(currentPlayer, amount);
    if (!result.ok) return result;
    await PlayersRepo.adjustCredits(opponentId, amount);
    await DiplomaticStatesRepo.modifyStanding(opponentId, currentPlayer, delta);
    await TreatiesRepo.setStandingImprovedTurn(currentPlayer, opponentId, (player.turn ?? 0) + 1);
    return result;
  });
  if (!spend.ok) {
    return fail(400, `Insufficient credits: need ${amount}, have ${spend.credits.toFixed(1)}`);
  }
  return ok({ creditsRemaining: spend.credits, standingDelta: delta });
}
