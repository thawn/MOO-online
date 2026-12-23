import {
  canOfferTreaty,
  getTreatyFormationBonus,
  getTreatyGoodwillTarget,
  TREATY_GOODWILL_TURNS,
  treatyBlocksCombat,
  type PendingTreatyOffer,
} from '@mooo/shared';
import { PendingTreatyOffersRepo } from '../db/repositories/PendingTreatyOffersRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { cancelAttacksAgainst, findAttackOrdersAgainst } from './treatyAttackCancellation.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function listPendingTreatyOffersForPlayer(
  playerId: number
): Promise<PendingTreatyOffer[]> {
  const pending = await PendingTreatyOffersRepo.getPendingForRecipient(playerId);
  const offers: PendingTreatyOffer[] = [];
  for (const record of pending) {
    const proposer = await PlayersRepo.getById(record.proposerId);
    const cancelsAttacks = treatyBlocksCombat(record.treatyType);
    const attackOrders = cancelsAttacks
      ? await findAttackOrdersAgainst(playerId, record.proposerId)
      : { count: 0 };
    offers.push({
      id: record.id,
      proposerId: record.proposerId,
      proposerName: proposer?.name ?? `Player ${record.proposerId}`,
      treatyType: record.treatyType,
      cancelsAttacks,
      attackOrdersToCancel: attackOrders.count,
    });
  }
  return offers;
}

export async function acceptPendingTreatyOffer(
  currentPlayerId: number,
  offerId: number
): Promise<ServiceResult<{ proposerId: number; treatyType: string; cancelledAttacks: number }>> {
  const offer = await PendingTreatyOffersRepo.getById(offerId);
  if (!offer) return fail(404, 'Treaty offer not found');
  if (offer.recipientId !== currentPlayerId) {
    return fail(403, 'Treaty offer does not belong to this player');
  }
  if (offer.status !== 'pending') {
    return fail(409, 'Treaty offer has already been resolved');
  }

  const existingTreaty = await TreatiesRepo.getPlayerTreaty(offer.proposerId, currentPlayerId);
  if (!canOfferTreaty(existingTreaty?.treatyType, offer.treatyType)) {
    return fail(400, 'Cannot accept this treaty type given the current diplomatic state');
  }

  const player = await PlayersRepo.getById(currentPlayerId);
  if (!player) return fail(404, `Player ${currentPlayerId} not found`);
  const currentTurn = player.turn ?? 0;

  await TreatiesRepo.createOrReplace(
    offer.proposerId,
    currentPlayerId,
    offer.treatyType,
    currentTurn + 1,
    currentTurn + 1
  );

  let cancelledAttacks = 0;
  if (treatyBlocksCombat(offer.treatyType)) {
    const target = getTreatyGoodwillTarget(offer.treatyType);
    await TreatiesRepo.setGoodwill(
      offer.proposerId,
      currentPlayerId,
      target,
      TREATY_GOODWILL_TURNS
    );
    cancelledAttacks = await cancelAttacksAgainst(currentPlayerId, offer.proposerId);
  } else {
    const formationBonus = getTreatyFormationBonus(offer.treatyType);
    if (formationBonus > 0) {
      await DiplomaticStatesRepo.modifyStanding(offer.proposerId, currentPlayerId, formationBonus);
      await DiplomaticStatesRepo.modifyStanding(currentPlayerId, offer.proposerId, formationBonus);
    }
  }

  await PendingTreatyOffersRepo.setStatus(offerId, 'accepted');
  return ok({
    proposerId: offer.proposerId,
    treatyType: offer.treatyType,
    cancelledAttacks,
  });
}

export async function declinePendingTreatyOffer(
  currentPlayerId: number,
  offerId: number
): Promise<ServiceResult<{ proposerId: number }>> {
  const offer = await PendingTreatyOffersRepo.getById(offerId);
  if (!offer) return fail(404, 'Treaty offer not found');
  if (offer.recipientId !== currentPlayerId) {
    return fail(403, 'Treaty offer does not belong to this player');
  }
  if (offer.status !== 'pending') {
    return fail(409, 'Treaty offer has already been resolved');
  }
  await PendingTreatyOffersRepo.setStatus(offerId, 'declined');
  return ok({ proposerId: offer.proposerId });
}
