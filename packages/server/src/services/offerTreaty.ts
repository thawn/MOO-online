import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import {
  canOfferTreaty,
  treatyOfferAccepted,
  getTreatyFormationBonus,
  TREATY_COOLDOWN_TURNS,
  type TreatyType,
  clampStanding,
} from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';

/** Cooldown turns between treaty proposals for the same player pair. */
const COOLDOWN = TREATY_COOLDOWN_TURNS;

export async function offerTreaty(
  currentPlayerId: number,
  opponentId: number,
  treatyType: TreatyType
): Promise<ServiceResult<{ accepted: boolean; treatyType: TreatyType; standingDelta: number }>> {
  if (currentPlayerId === opponentId) {
    return fail(400, 'Cannot form a treaty with yourself');
  }

  const player = await PlayersRepo.getById(currentPlayerId);
  if (!player) {
    return fail(404, 'Player not found');
  }

  const opponent = await PlayersRepo.getById(opponentId);
  if (!opponent) {
    return fail(404, 'Opponent not found');
  }

  if (opponent.status !== 'active') {
    return fail(400, 'Cannot form a treaty with a defeated player');
  }

  // Check cooldown (bypass for war declarations)
  const lastProposalTurn = await TreatiesRepo.getLastProposalTurn(currentPlayerId, opponentId);
  const currentTurn = player.turn ?? 0;
  if (treatyType !== 'war' && currentTurn - lastProposalTurn < COOLDOWN) {
    const remaining = COOLDOWN - (currentTurn - lastProposalTurn);
    return fail(400, `Treaty proposal on cooldown. Try again in ${remaining} turn(s).`);
  }

  // Check state gates
  const existingTreaty = await TreatiesRepo.getPlayerTreaty(currentPlayerId, opponentId);
  if (!canOfferTreaty(existingTreaty?.treatyType, treatyType)) {
    return fail(400, 'Cannot offer this treaty type given the current diplomatic state');
  }

  // War treaty can only be offered if standing is negative (hostile declaration)
  if (treatyType === 'war') {
    const standing = await DiplomaticStatesRepo.getStanding(currentPlayerId, opponentId);
    if (standing >= 0) {
      return fail(400, 'Cannot declare war on a player with whom you have positive standing');
    }
  }

  // Compute acceptance using proposer's standing toward opponent
  const standing = await DiplomaticStatesRepo.getStanding(currentPlayerId, opponentId);
  const accepted = treatyOfferAccepted(standing, treatyType);

  // Always update cooldown
  await TreatiesRepo.setLastProposalTurn(currentPlayerId, opponentId, currentTurn + 1);

  if (!accepted) {
    return ok({ accepted: false, treatyType, standingDelta: 0 });
  }

  // Treaty accepted - create/update the treaty
  const createdTurn = currentTurn + 1;
  await TreatiesRepo.createOrReplace(
    currentPlayerId,
    opponentId,
    treatyType,
    createdTurn,
    currentTurn + 1
  );

  // Apply formation bonus (symmetric)
  let formationBonus = 0;
  if (treatyType !== 'war') {
    formationBonus = getTreatyFormationBonus(treatyType);
    if (formationBonus > 0) {
      await DiplomaticStatesRepo.modifyStanding(currentPlayerId, opponentId, formationBonus);
      await DiplomaticStatesRepo.modifyStanding(opponentId, currentPlayerId, formationBonus);
    }
  }

  return ok({ accepted: true, treatyType, standingDelta: formationBonus });
}
