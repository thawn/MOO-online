import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import {
  standingDeltaFromCredits,
  computeTechBonuses,
  computeTotalCreditGeneration,
} from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';

/** Compute opponent's total credit income per turn from their planets. */
async function computeOpponentIncome(
  opponentId: number,
  opponent: import('@mooo/shared').Player
): Promise<number> {
  const [planets, planetSpecials, opponentTechIds, allTechs] = await Promise.all([
    PlanetsRepo.getByOwner(opponentId),
    GameConfigRepo.getPlanetSpecialBonuses(),
    PlayerTechsRepo.getPlayerTechs(opponentId),
    TechRepo.getAll(),
  ]);
  if (planets.length === 0) return 0;
  const opponentTechs = allTechs.filter((t) => opponentTechIds.includes(t.id));
  const techBonuses = computeTechBonuses(opponentTechs);
  return computeTotalCreditGeneration(planets, opponent, planetSpecials, techBonuses);
}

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

  // Update standing based on opponent's income per turn
  const opponentIncome = await computeOpponentIncome(opponentId, opponent);
  const delta = standingDeltaFromCredits(amount, opponentIncome);
  await DiplomaticStatesRepo.modifyStanding(currentPlayer, opponentId, delta);
  await TreatiesRepo.setStandingImprovedTurn(currentPlayer, opponentId, (player.turn ?? 0) + 1);

  const creditsRemaining = (player.credits ?? 0) - amount;
  return ok({ creditsRemaining, standingDelta: delta });
}
