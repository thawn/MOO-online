import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { TributesRepo } from '../db/repositories/TributesRepo.js';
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

const MAX_DURATION = 10;
const MIN_DURATION = 1;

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

export async function offerTribute(
  currentPlayer: number,
  opponentId: number,
  amountPerTurn: number,
  duration: number
): Promise<
  ServiceResult<{
    immediateStandingDelta: number;
    perTurnStandingDelta: number;
    perTurnCredits: number;
    duration: number;
    perTurnRemainder: number;
  }>
> {
  if (!Number.isInteger(amountPerTurn) || amountPerTurn <= 0) {
    return fail(400, 'Amount per turn must be a positive integer');
  }
  if (!Number.isInteger(duration) || duration < MIN_DURATION || duration > MAX_DURATION) {
    return fail(400, `Duration must be between ${MIN_DURATION} and ${MAX_DURATION} turns`);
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
    return fail(400, 'Cannot offer tribute to a defeated player');
  }

  // Cannot tribute while at war
  const standing = await DiplomaticStatesRepo.getStanding(currentPlayer, opponentId);
  if (standing < -30) {
    return fail(400, 'Cannot offer tribute while at war');
  }

  // No existing tribute for this pair (either direction)
  const existing = await TributesRepo.get(currentPlayer, opponentId);
  if (existing) {
    return fail(400, 'You already have an active tribute agreement with this player');
  }
  const reverseExisting = await TributesRepo.get(opponentId, currentPlayer);
  if (reverseExisting) {
    return fail(400, 'This player already has an active tribute agreement with you');
  }

  // Cap: amount per turn <= 10% of balance
  const maxAllowable = Math.max(10, Math.floor((player.credits ?? 0) * 0.1));
  if (amountPerTurn > maxAllowable) {
    return fail(400, `Maximum per-turn amount is ${maxAllowable} credits (10% of your balance)`);
  }

  // Payer must have enough credits for the first payment + any additional turns
  const totalCost = amountPerTurn * duration;
  if ((player.credits ?? 0) < totalCost) {
    return fail(
      400,
      `Insufficient credits for full tribute: need ${totalCost}, have ${(player.credits ?? 0).toFixed(1)}`
    );
  }

  // Compute standing split
  const opponentIncome = await computeOpponentIncome(opponentId, opponent);
  const totalAmount = amountPerTurn * duration;
  const totalDelta = standingDeltaFromCredits(totalAmount, opponentIncome);
  const immediateDelta = Math.round(totalDelta * 0.3);
  const remaining70 = totalDelta - immediateDelta;
  const perTurnDelta = Math.floor(remaining70 / duration);
  const perTurnRemainder = remaining70 - perTurnDelta * duration;

  // Deduct total cost from payer
  await PlayersRepo.updateColumnForOwner(
    currentPlayer,
    currentPlayer,
    'credits',
    (player.credits ?? 0) - totalCost
  );

  // Add first turn payment to recipient
  await PlayersRepo.updateColumnForOwner(
    opponentId,
    opponentId,
    'credits',
    (opponent.credits ?? 0) + amountPerTurn
  );

  // Apply immediate standing delta
  if (immediateDelta !== 0) {
    await DiplomaticStatesRepo.modifyStanding(currentPlayer, opponentId, immediateDelta);
  }

  const createdTurn = (player.turn ?? 0) + 1;
  await TreatiesRepo.setStandingImprovedTurn(currentPlayer, opponentId, createdTurn);

  // Create tribute record
  await TributesRepo.create(
    currentPlayer,
    opponentId,
    amountPerTurn,
    duration,
    totalDelta,
    perTurnDelta,
    immediateDelta,
    createdTurn
  );

  return ok({
    immediateStandingDelta: immediateDelta,
    perTurnStandingDelta: perTurnDelta,
    perTurnCredits: amountPerTurn,
    duration,
    perTurnRemainder,
  });
}
