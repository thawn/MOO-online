import {
  TREATY_TYPES,
  counterCompensationBudget,
  counterOfferAcceptanceProbability,
  counterOfferAccepted,
  treatyBlocksCombat,
  treatyCompensationDeficit,
  getPlayerTreatyThresholdFactor,
  type CounterTreatyOffer,
  type PendingTreatyOffer,
  type ProposerAssets,
  type TreatyOfferResolution,
  type TreatySweeteners,
  type TreatyType,
} from '@mooo/shared';
import {
  PendingTreatyOffersRepo,
  type PendingTreatyOfferRecord,
} from '../db/repositories/PendingTreatyOffersRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { AiAttackCampaignsRepo } from '../db/repositories/AiAttackCampaignsRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { cancelAttacksAgainst, findAttackOrdersAgainst } from './treatyAttackCancellation.js';
import {
  applyTreatyAgreement,
  computeSweetenerValue,
  isValidCounterTreaty,
  listProposerAssets,
  normalizeSweeteners,
  validateSweeteners,
} from './treatyNegotiation.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function listPendingTreatyOffersForPlayer(
  playerId: number
): Promise<PendingTreatyOffer[]> {
  const pending = await PendingTreatyOffersRepo.getPendingForRecipient(playerId);
  const offers: PendingTreatyOffer[] = [];
  for (const record of pending) {
    const proposer = await PlayersRepo.getById(record.proposerId);
    const existingTreaty = await TreatiesRepo.getPlayerTreaty(record.proposerId, playerId);
    const informational = record.treatyType === 'war';
    const cancelsAttacks = !informational && treatyBlocksCombat(record.treatyType);
    const attackOrders = cancelsAttacks
      ? await findAttackOrdersAgainst(playerId, record.proposerId)
      : { count: 0 };
    const assets = await listProposerAssets(record.proposerId, playerId);
    const playerAssetDetails = await listProposerAssets(playerId, record.proposerId);
    const standing = await DiplomaticStatesRepo.getStanding(playerId, record.proposerId);
    const proposerStanding = await DiplomaticStatesRepo.getStanding(record.proposerId, playerId);
    const proposerAssets: ProposerAssets = {
      credits: assets.credits,
      techs: assets.techs,
      planets: assets.planets,
      recipientIncome: assets.recipientIncome,
    };
    const playerAssets: ProposerAssets = {
      credits: playerAssetDetails.credits,
      techs: playerAssetDetails.techs,
      planets: playerAssetDetails.planets,
      recipientIncome: playerAssetDetails.recipientIncome,
    };
    const counterTreatyOptions = informational
      ? []
      : TREATY_TYPES.filter(
          (treatyType) =>
            isValidCounterTreaty(existingTreaty?.treatyType, treatyType) &&
            !(treatyType === 'trade' && existingTreaty?.tradeActive)
        );
    offers.push({
      id: record.id,
      proposerId: record.proposerId,
      proposerName: proposer?.name ?? `Player ${record.proposerId}`,
      treatyType: record.treatyType,
      informational,
      cancelsAttacks,
      attackOrdersToCancel: attackOrders.count,
      sweeteners: record.sweeteners,
      sweetenerValue: computeSweetenerValue(assets, record.sweeteners),
      recipientStanding: standing,
      proposerStanding,
      standingGap: treatyCompensationDeficit(
        record.treatyType,
        standing,
        proposerStanding,
        proposer ? getPlayerTreatyThresholdFactor(proposer) : 1
      ),
      proposerThresholdFactor: proposer ? getPlayerTreatyThresholdFactor(proposer) : 1,
      proposerAssets,
      playerAssets,
      counterAttempted: record.counterAttempted,
      canCounter: !informational && !record.counterAttempted,
      counterTreatyOptions,
    });
  }
  return offers;
}

async function loadPendingOffer(
  currentPlayerId: number,
  offerId: number,
  options: { requirePending?: boolean } = {}
): Promise<ServiceResult<PendingTreatyOfferRecord>> {
  const offer = await PendingTreatyOffersRepo.getById(offerId);
  if (!offer) return fail(404, 'Treaty offer not found');
  if (offer.recipientId !== currentPlayerId) {
    return fail(403, 'Treaty offer does not belong to this player');
  }
  if (options.requirePending !== false && offer.status !== 'pending') {
    return fail(409, 'Treaty offer has already been resolved');
  }
  return ok(offer);
}

export async function acceptPendingTreatyOffer(
  currentPlayerId: number,
  offerId: number
): Promise<
  ServiceResult<{ proposerId: number; treatyType: TreatyType; resolution: TreatyOfferResolution }>
> {
  const loaded = await loadPendingOffer(currentPlayerId, offerId);
  if (!loaded.ok) return loaded;
  const offer = loaded.data;
  if (offer.treatyType === 'war') {
    return fail(400, 'War declarations must be acknowledged');
  }

  const agreement = await applyTreatyAgreement(
    offer.proposerId,
    currentPlayerId,
    offer.treatyType,
    offer.sweeteners
  );
  if (!agreement.ok) return agreement;

  await PendingTreatyOffersRepo.setStatus(offerId, 'accepted');
  return ok({
    proposerId: offer.proposerId,
    treatyType: offer.treatyType,
    resolution: {
      offerId,
      outcome: 'accepted',
      message: `Treaty accepted. Attacks cancelled: ${agreement.data.cancelledAttacks}.`,
    },
  });
}

export async function acknowledgeWarOffer(
  currentPlayerId: number,
  offerId: number
): Promise<ServiceResult<{ proposerId: number; resolution: TreatyOfferResolution }>> {
  const loaded = await loadPendingOffer(currentPlayerId, offerId);
  if (!loaded.ok) return loaded;
  const offer = loaded.data;
  if (offer.treatyType !== 'war') {
    return fail(400, 'Only war declarations can be acknowledged');
  }

  const agreement = await applyTreatyAgreement(offer.proposerId, currentPlayerId, 'war', {
    credits: 0,
    techIds: [],
    planetIds: [],
  });
  if (!agreement.ok) return agreement;

  const campaign = await AiAttackCampaignsRepo.get(offer.proposerId, currentPlayerId);
  if (campaign?.status === 'pending') {
    const recipient = await PlayersRepo.getById(currentPlayerId);
    await AiAttackCampaignsRepo.upsert({
      ...campaign,
      status: 'active',
      updatedTurn: recipient?.turn ?? campaign.updatedTurn,
    });
  }

  await PendingTreatyOffersRepo.setStatus(offerId, 'accepted');
  return ok({
    proposerId: offer.proposerId,
    resolution: {
      offerId,
      outcome: 'acknowledged',
      message: 'War declaration acknowledged.',
    },
  });
}

export async function declinePendingTreatyOffer(
  currentPlayerId: number,
  offerId: number
): Promise<ServiceResult<{ proposerId: number; resolution: TreatyOfferResolution }>> {
  const loaded = await loadPendingOffer(currentPlayerId, offerId);
  if (!loaded.ok) return loaded;
  const offer = loaded.data;
  if (offer.treatyType === 'war') {
    return fail(400, 'War declarations cannot be declined');
  }
  await PendingTreatyOffersRepo.setStatus(offerId, 'declined');
  return ok({
    proposerId: offer.proposerId,
    resolution: { offerId, outcome: 'declined', message: 'Treaty offer declined.' },
  });
}

export async function counterPendingTreatyOffer(
  currentPlayerId: number,
  offerId: number,
  counterInput: CounterTreatyOffer
): Promise<
  ServiceResult<{ proposerId: number; accepted: boolean; resolution: TreatyOfferResolution }>
> {
  const loaded = await loadPendingOffer(currentPlayerId, offerId);
  if (!loaded.ok) return loaded;
  const offer = loaded.data;
  if (offer.treatyType === 'war') {
    return fail(400, 'War declarations cannot be countered');
  }
  if (offer.counterAttempted) {
    return fail(409, 'A counter-offer has already been attempted for this offer');
  }
  if (counterInput.treatyType === 'war') {
    return fail(400, 'Cannot counter with a war declaration');
  }

  const existingTreaty = await TreatiesRepo.getPlayerTreaty(offer.proposerId, currentPlayerId);
  if (!isValidCounterTreaty(existingTreaty?.treatyType, counterInput.treatyType)) {
    return fail(
      400,
      'This counter-offer treaty type is not valid from the current diplomatic state'
    );
  }
  if (counterInput.treatyType === 'trade' && existingTreaty?.tradeActive) {
    return fail(400, 'Trade agreement already active');
  }
  if (counterInput.treatyType === 'joint_research' && existingTreaty?.jointResearchActive) {
    return fail(400, 'Joint research agreement already active');
  }

  const assets = await listProposerAssets(offer.proposerId, currentPlayerId);
  const playerAssets = await listProposerAssets(currentPlayerId, offer.proposerId);
  const requested = normalizeSweeteners(counterInput.sweeteners);
  const playerOffered = normalizeSweeteners(counterInput.playerSweeteners);
  const requestedError = validateSweeteners(assets, requested);
  if (requestedError) return fail(400, requestedError);
  const offeredError = validateSweeteners(playerAssets, playerOffered);
  if (offeredError) return fail(400, offeredError);

  const requestedValue = computeSweetenerValue(assets, requested);
  const offeredValue = computeSweetenerValue(playerAssets, playerOffered);
  const originalValue = computeSweetenerValue(assets, offer.sweeteners);
  const proposer = await PlayersRepo.getById(offer.proposerId);
  const thresholdFactor = proposer ? getPlayerTreatyThresholdFactor(proposer) : 1;
  const budget = counterCompensationBudget(
    offer.treatyType,
    counterInput.treatyType,
    originalValue,
    thresholdFactor
  );
  const probability = counterOfferAcceptanceProbability(
    offer.treatyType,
    counterInput.treatyType,
    originalValue,
    requestedValue,
    offeredValue,
    thresholdFactor
  );
  const accepted = counterOfferAccepted(
    offer.treatyType,
    counterInput.treatyType,
    originalValue,
    requestedValue,
    offeredValue,
    thresholdFactor
  );

  if (!accepted) {
    await PendingTreatyOffersRepo.setCounterAttempted(offerId, true);
    return ok({
      proposerId: offer.proposerId,
      accepted: false,
      resolution: {
        offerId,
        outcome: 'counter_rejected',
        message: `Counter-offer rejected by AI (acceptance chance: ${Math.round(probability * 100)}%). Adjusted AI budget: ${budget} standing; requested ${requestedValue}, offered ${offeredValue}.`,
      },
    });
  }

  const agreement = await applyTreatyAgreement(
    offer.proposerId,
    currentPlayerId,
    counterInput.treatyType,
    requested,
    playerOffered
  );
  if (!agreement.ok) return agreement;

  await PendingTreatyOffersRepo.setCounterAttempted(offerId, true);
  await PendingTreatyOffersRepo.setStatus(offerId, 'accepted');
  return ok({
    proposerId: offer.proposerId,
    accepted: true,
    resolution: {
      offerId,
      outcome: 'counter_accepted',
      message: 'Counter-offer accepted.',
    },
  });
}

export { cancelAttacksAgainst };
export type { TreatySweeteners };
