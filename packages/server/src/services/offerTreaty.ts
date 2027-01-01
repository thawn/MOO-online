import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import {
  aiCounterOfferOffered,
  canInitiateDiplomacy,
  clampStanding,
  computeSweetenerValue,
  getPlayerTreatyThresholdFactor,
  getTreatyGoodwillTarget,
  normalizeSweeteners,
  round2,
  TREATY_COUNTER_TARGET_PROBABILITY,
  TREATY_TYPES,
  treatyAcceptanceWithSweeteners,
  treatyOfferAccepted,
  treatyProposalCooldownRemaining,
  treatyStandingForProbability,
  type ProposerAssets,
  type TreatyCounterOffer,
  type TreatyNegotiationContext,
  type TreatySweeteners,
  type TreatyType,
} from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';
import { loadDiplomaticPair } from './diplomacyGuards.js';
import {
  buildSweetenerBundleFromAssets,
  finalizeAcceptedAgreement,
  isValidCounterTreaty,
  listProposerAssets,
  treatyProposalError,
  validateSweeteners,
  type ProposerAssetDetails,
} from './treatyNegotiation.js';

function toProposerAssets(assets: ProposerAssetDetails): ProposerAssets {
  return {
    credits: assets.credits,
    techs: assets.techs,
    planets: assets.planets,
    recipientIncome: assets.recipientIncome,
  };
}

function sweetenerAdditions(original: TreatySweeteners, total: TreatySweeteners): TreatySweeteners {
  return {
    credits: Math.max(0, total.credits - original.credits),
    techIds: total.techIds.filter((id) => !original.techIds.includes(id)),
    planetIds: total.planetIds.filter((id) => !original.planetIds.includes(id)),
  };
}

interface CounterBuildInput {
  assets: ProposerAssetDetails;
  standing: number;
  thresholdFactor: number;
  requestedTreatyType: TreatyType;
  originalSweeteners: TreatySweeteners;
  originalValue: number;
  existingTreaty: TreatyType | undefined;
  tradeActive?: boolean;
  jointResearchActive?: boolean;
}

/**
 * Build the AI's counter-offer for a rejected player-initiated proposal.
 * Prefers the requested treaty with additional compensation; if the player
 * cannot reach the target chance even with all assets, falls back to lower
 * valid treaty tiers; otherwise returns null.
 */
function buildAiCounterOffer(input: CounterBuildInput): TreatyCounterOffer | null {
  const {
    assets,
    standing,
    thresholdFactor,
    requestedTreatyType,
    originalSweeteners,
    originalValue,
  } = input;
  const target = TREATY_COUNTER_TARGET_PROBABILITY;
  const requestedStanding = treatyStandingForProbability(
    target,
    requestedTreatyType,
    thresholdFactor
  );
  const requestedDeficit = Math.max(0, round2(requestedStanding - standing));

  // 1. Same treaty, extending the player's existing offer.
  const sameTier = buildSweetenerBundleFromAssets(assets, requestedDeficit, originalSweeteners);
  if (sameTier.achievable) {
    const additionalSweeteners = sweetenerAdditions(originalSweeteners, sameTier.sweeteners);
    return {
      treatyType: requestedTreatyType,
      requestedTreatyType,
      sweeteners: sameTier.sweeteners,
      additionalSweeteners,
      value: sameTier.value,
      additionalValue: Math.max(0, round2(sameTier.value - originalValue)),
      targetAcceptanceChance: target,
      guaranteed: true,
    };
  }

  // 2. Lower/different valid treaty tiers, highest first.
  const requestedTierValue = getTreatyGoodwillTarget(requestedTreatyType, thresholdFactor);
  const candidates = TREATY_TYPES.filter(
    (treatyType) =>
      treatyType !== 'war' &&
      treatyType !== requestedTreatyType &&
      isValidCounterTreaty(input.existingTreaty, treatyType) &&
      !(treatyType === 'trade' && input.tradeActive) &&
      !(treatyType === 'joint_research' && input.jointResearchActive) &&
      getTreatyGoodwillTarget(treatyType, thresholdFactor) <= requestedTierValue + 0.005
  ).sort(
    (a, b) =>
      getTreatyGoodwillTarget(b, thresholdFactor) - getTreatyGoodwillTarget(a, thresholdFactor)
  );

  for (const candidate of candidates) {
    const candidateStanding = treatyStandingForProbability(target, candidate, thresholdFactor);
    if (candidateStanding > 100) continue;
    const deficit = Math.max(0, round2(candidateStanding - standing));
    const built = buildSweetenerBundleFromAssets(assets, deficit);
    if (!built.achievable) continue;
    const additionalSweeteners = sweetenerAdditions(originalSweeteners, built.sweeteners);
    return {
      treatyType: candidate,
      requestedTreatyType,
      sweeteners: built.sweeteners,
      additionalSweeteners,
      value: built.value,
      additionalValue: Math.max(0, round2(built.value - originalValue)),
      targetAcceptanceChance: target,
      guaranteed: true,
    };
  }

  // 3. Even all available assets cannot reach the target: no counter-offer.
  return null;
}

/** Load the player's transferable assets and threshold factor for a pair. */
export async function getTreatyNegotiationContext(
  currentPlayerId: number,
  opponentId: number
): Promise<ServiceResult<TreatyNegotiationContext>> {
  const pair = await loadDiplomaticPair(currentPlayerId, opponentId, {
    requireActiveOpponent: true,
    selfMessage: 'Cannot form a treaty with yourself',
    inactiveOpponentMessage: 'Cannot form a treaty with a defeated player',
  });
  if (!pair.ok) return pair;
  const { player } = pair.data;
  const assets = await listProposerAssets(currentPlayerId, opponentId);
  return ok({
    playerAssets: toProposerAssets(assets),
    thresholdFactor: getPlayerTreatyThresholdFactor(player),
  });
}

/** Shared accepted-offer application: uses formation policy and no recipient sweeteners. */
async function applyAcceptedOffer(
  currentPlayerId: number,
  opponentId: number,
  treatyType: TreatyType,
  sweetenersInput: TreatySweeteners,
  currentTurn: number
): Promise<ServiceResult<OfferTreatyData>> {
  const result = await finalizeAcceptedAgreement(currentPlayerId, opponentId, treatyType, {
    sweeteners: sweetenersInput,
    combatPolicy: 'formation',
    allowRecipientSweeteners: false,
    currentTurn,
  });
  if (!result.ok) return result;
  return ok({
    accepted: true,
    treatyType,
    standingDelta: round2(result.data.formationBonus + result.data.sweetenerValue),
  });
}

interface OfferTreatyData {
  accepted: boolean;
  treatyType: TreatyType;
  standingDelta: number;
  counterOffer?: TreatyCounterOffer;
}

export async function offerTreaty(
  currentPlayerId: number,
  opponentId: number,
  treatyType: TreatyType,
  sweetenersInput?: Partial<TreatySweeteners> | null
): Promise<ServiceResult<OfferTreatyData>> {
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
  const currentTurn = player.turn ?? 0;

  // Bypass cooldown only for war declarations
  const cooldownRemaining = treatyProposalCooldownRemaining(currentTurn, lastProposalTurn);
  if (treatyType !== 'war' && cooldownRemaining > 0) {
    return fail(400, `Treaty proposal on cooldown. Try again in ${cooldownRemaining} turn(s).`);
  }

  const existingTreaty = await TreatiesRepo.getPlayerTreaty(currentPlayerId, opponentId);
  const proposalError = treatyProposalError(existingTreaty, treatyType);
  if (proposalError) return fail(400, proposalError);

  const sweeteners = normalizeSweeteners(treatyType === 'war' ? null : sweetenersInput);
  let assets: ProposerAssetDetails | null = null;
  let sweetenerValue = 0;
  if (treatyType !== 'war' && !isZeroBundle(sweeteners)) {
    assets = await listProposerAssets(currentPlayerId, opponentId);
    const validationError = validateSweeteners(assets, sweeteners);
    if (validationError) return fail(400, validationError);
    sweetenerValue = computeSweetenerValue(assets, sweeteners);
  }

  const standing = await DiplomaticStatesRepo.getStanding(opponentId, currentPlayerId);
  const thresholdFactor = getPlayerTreatyThresholdFactor(player);
  const effectiveStanding = clampStanding(standing + sweetenerValue);
  const accepted = treatyOfferAccepted(effectiveStanding, treatyType, thresholdFactor);

  await TreatiesRepo.setLastProposalTurn(currentPlayerId, opponentId, currentTurn + 1);

  if (accepted) {
    return applyAcceptedOffer(currentPlayerId, opponentId, treatyType, sweeteners, currentTurn);
  }

  if (treatyType === 'war') {
    return ok({ accepted: false, treatyType, standingDelta: 0 });
  }

  // Rejected non-war offer: only counter when the offer was reasonably close.
  if (!aiCounterOfferOffered(effectiveStanding, treatyType, thresholdFactor)) {
    return ok({ accepted: false, treatyType, standingDelta: 0 });
  }

  const playerAssets = assets ?? (await listProposerAssets(currentPlayerId, opponentId));
  const counter = buildAiCounterOffer({
    assets: playerAssets,
    standing,
    thresholdFactor,
    requestedTreatyType: treatyType,
    originalSweeteners: sweeteners,
    originalValue: sweetenerValue,
    existingTreaty: existingTreaty?.treatyType,
    tradeActive: existingTreaty?.tradeActive ?? false,
    jointResearchActive: existingTreaty?.jointResearchActive ?? false,
  });

  return ok({
    accepted: false,
    treatyType,
    standingDelta: 0,
    counterOffer: counter ?? undefined,
  });
}

function isZeroBundle(sweeteners: TreatySweeteners): boolean {
  return (
    sweeteners.credits === 0 && sweeteners.techIds.length === 0 && sweeteners.planetIds.length === 0
  );
}

export async function acceptTreatyCounterOffer(
  currentPlayerId: number,
  opponentId: number,
  treatyType: TreatyType,
  sweetenersInput: Partial<TreatySweeteners> | null | undefined
): Promise<ServiceResult<OfferTreatyData>> {
  const pair = await loadDiplomaticPair(currentPlayerId, opponentId, {
    requireActiveOpponent: true,
    selfMessage: 'Cannot form a treaty with yourself',
    inactiveOpponentMessage: 'Cannot form a treaty with a defeated player',
  });
  if (!pair.ok) return pair;
  const { player } = pair.data;
  if (treatyType === 'war') {
    return fail(400, 'Cannot accept a war declaration as a counter-offer');
  }
  if (!canInitiateDiplomacy(player)) {
    return fail(403, 'Diplomatic Protocols (Sociology level 1) required');
  }

  const existingTreaty = await TreatiesRepo.getPlayerTreaty(currentPlayerId, opponentId);
  const proposalError = treatyProposalError(existingTreaty, treatyType);
  if (proposalError) return fail(400, proposalError);

  const sweeteners = normalizeSweeteners(sweetenersInput);
  const assets = await listProposerAssets(currentPlayerId, opponentId);
  const validationError = validateSweeteners(assets, sweeteners);
  if (validationError) return fail(400, validationError);
  const sweetenerValue = computeSweetenerValue(assets, sweeteners);
  const standing = await DiplomaticStatesRepo.getStanding(opponentId, currentPlayerId);
  const thresholdFactor = getPlayerTreatyThresholdFactor(player);
  const chance = treatyAcceptanceWithSweeteners(
    standing,
    treatyType,
    sweetenerValue,
    thresholdFactor
  );
  if (chance + 1e-6 < TREATY_COUNTER_TARGET_PROBABILITY) {
    return fail(
      400,
      `Counter-offer does not reach the required ${Math.round(
        TREATY_COUNTER_TARGET_PROBABILITY * 100
      )}% acceptance chance`
    );
  }

  const currentTurn = player.turn ?? 0;
  return applyAcceptedOffer(currentPlayerId, opponentId, treatyType, sweeteners, currentTurn);
}
