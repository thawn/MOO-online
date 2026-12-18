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
import { loadDiplomaticPair } from './diplomacyGuards.js';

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

  const pair = await loadDiplomaticPair(currentPlayer, opponentId, {
    requireActiveOpponent: true,
    selfMessage: 'Cannot send credits to yourself',
    inactiveOpponentMessage: 'Cannot send credits to a defeated player',
  });
  if (!pair.ok) return pair;
  const { player, opponent } = pair.data;

  const maxAllowable = Math.floor(player.credits ?? 0);
  if (amount > maxAllowable) {
    return fail(400, `Maximum transfer is ${maxAllowable} credits (your full balance)`);
  }

  const spend = await PlayersRepo.trySpendCredits(currentPlayer, amount);
  if (!spend.ok) {
    return fail(400, `Insufficient credits: need ${amount}, have ${spend.credits.toFixed(1)}`);
  }

  await PlayersRepo.adjustCredits(opponentId, amount);

  // Update standing based on opponent's income per turn
  const opponentIncome = await computeOpponentIncome(opponentId, opponent);
  const delta = standingDeltaFromCredits(amount, opponentIncome);
  await DiplomaticStatesRepo.modifyStanding(opponentId, currentPlayer, delta);
  await TreatiesRepo.setStandingImprovedTurn(currentPlayer, opponentId, (player.turn ?? 0) + 1);

  return ok({ creditsRemaining: spend.credits, standingDelta: delta });
}
