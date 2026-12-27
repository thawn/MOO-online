import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import {
  canInitiateDiplomacy,
  canOfferTreaty,
  getPlayerTreatyThresholdFactor,
  treatyOfferAccepted,
  getTreatyFormationBonus,
  getTreatyBreakingPenalty,
  TREATY_COOLDOWN_TURNS,
  type TreatyType,
} from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';
import { loadDiplomaticPair } from './diplomacyGuards.js';

const COOLDOWN = TREATY_COOLDOWN_TURNS;

export async function offerTreaty(
  currentPlayerId: number,
  opponentId: number,
  treatyType: TreatyType
): Promise<ServiceResult<{ accepted: boolean; treatyType: TreatyType; standingDelta: number }>> {
  const pair = await loadDiplomaticPair(currentPlayerId, opponentId, {
    requireActiveOpponent: true,
    selfMessage: 'Cannot form a treaty with yourself',
    inactiveOpponentMessage: 'Cannot form a treaty with a defeated player',
  });
  if (!pair.ok) return pair;
  const { player } = pair.data;
  if (treatyType !== 'war' && !canInitiateDiplomacy(player)) {
    return fail(403, 'Diplomatic Protocols (Sociology level 1) required');
  }

  const lastProposalTurn = await TreatiesRepo.getLastProposalTurn(currentPlayerId, opponentId);
  const lastStandingImprovedTurn = await TreatiesRepo.getStandingImprovedTurn(
    currentPlayerId,
    opponentId
  );
  const currentTurn = player.turn ?? 0;

  // Bypass cooldown for war declarations or when a positive standing action lifted it
  if (
    treatyType !== 'war' &&
    lastStandingImprovedTurn <= lastProposalTurn &&
    currentTurn - lastProposalTurn < COOLDOWN
  ) {
    const remaining = COOLDOWN - (currentTurn - lastProposalTurn);
    return fail(400, `Treaty proposal on cooldown. Try again in ${remaining} turn(s).`);
  }

  const existingTreaty = await TreatiesRepo.getPlayerTreaty(currentPlayerId, opponentId);
  if (treatyType === 'trade' && existingTreaty?.tradeActive) {
    return fail(400, 'Trade agreement already active');
  }
  if (!canOfferTreaty(existingTreaty?.treatyType, treatyType)) {
    return fail(400, 'Cannot offer this treaty type given the current diplomatic state');
  }

  const standing = await DiplomaticStatesRepo.getStanding(opponentId, currentPlayerId);
  const accepted = treatyOfferAccepted(
    standing,
    treatyType,
    getPlayerTreatyThresholdFactor(player)
  );

  await TreatiesRepo.setLastProposalTurn(currentPlayerId, opponentId, currentTurn + 1);

  if (!accepted) {
    return ok({ accepted: false, treatyType, standingDelta: 0 });
  }

  const createdTurn = currentTurn + 1;
  await TreatiesRepo.createOrReplace(
    currentPlayerId,
    opponentId,
    treatyType,
    createdTurn,
    currentTurn + 1
  );

  let formationBonus = 0;
  if (treatyType !== 'war') {
    formationBonus = getTreatyFormationBonus(treatyType);
    if (formationBonus > 0) {
      await DiplomaticStatesRepo.modifyStanding(currentPlayerId, opponentId, formationBonus);
      await DiplomaticStatesRepo.modifyStanding(opponentId, currentPlayerId, formationBonus);
    }
  } else if (accepted) {
    const oppStandingTowardPlayer = await DiplomaticStatesRepo.getStanding(
      opponentId,
      currentPlayerId
    );
    const warPenalty = -Math.max(0, Math.floor((oppStandingTowardPlayer + 50) / 2));
    if (warPenalty < 0) {
      await DiplomaticStatesRepo.modifyStanding(currentPlayerId, opponentId, warPenalty);
      await DiplomaticStatesRepo.modifyStanding(opponentId, currentPlayerId, warPenalty);
    }
    if (existingTreaty?.tradeActive) {
      const tradePenalty = getTreatyBreakingPenalty('trade');
      await DiplomaticStatesRepo.modifyStanding(currentPlayerId, opponentId, tradePenalty);
      await DiplomaticStatesRepo.modifyStanding(opponentId, currentPlayerId, tradePenalty);
    }
  }

  return ok({ accepted: true, treatyType, standingDelta: formationBonus });
}
