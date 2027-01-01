import {
  canInitiateDiplomacy,
  canOfferTreaty,
  clampStanding,
  computeSweetenerValue,
  getTreatyFormationBonus,
  getPlayerTreatyThresholdFactor,
  normalizeSweeteners,
  treatyBlocksCombat,
  treatyOfferAcceptedDeterministically,
  treatyStandingDeficit,
  type TreatyType,
} from '@mooo/shared';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { pool } from '../db/connection.js';
import {
  rollbackTransaction,
  withTransaction,
  type PoolWithTransactions,
} from '../db/transaction.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';
import { buildSweetenerBundle, treatyProposalError } from './treatyAssets.js';
import { applyTreatyAgreement, applyWarDeclaration } from './treatyAgreement.js';
import {
  recordAiAttackCampaign,
  validateAttackCampaignTargets,
  type AttackCampaignTargetInput,
} from './aiAttackCampaigns.js';

export { computeSweetenerValue, normalizeSweeteners };
export {
  type ProposerAssetDetails,
  buildSweetenerBundle,
  buildSweetenerBundleFromAssets,
  isEmptySweeteners,
  listProposerAssets,
  totalSweetenerCapacity,
  treatyProposalError,
  validateSweeteners,
  type SweetenerBundleBuild,
} from './treatyAssets.js';
export {
  applySweeteners,
  applyTreatyAgreement,
  finalizeAcceptedAgreement,
  type AcceptedAgreementOptions,
  type AcceptedAgreementResult,
} from './treatyAgreement.js';

/**
 * Resolve an AI-to-AI (or all-AI trainer) treaty proposal with sweeteners.
 * Non-war offers are accepted probabilistically using effective standing
 * (standing + sweetener value); accepted offers apply the same agreement rules.
 */
export async function resolveAiTreatyOffer(
  proposerId: number,
  recipientId: number,
  treatyType: TreatyType,
  options: { attackTargets?: AttackCampaignTargetInput[] } = {}
): Promise<ServiceResult<{ accepted: boolean; treatyType: TreatyType; standingDelta: number }>> {
  const recipient = await PlayersRepo.getById(recipientId);
  const proposer = await PlayersRepo.getById(proposerId);
  if (!recipient || !proposer) return fail(404, 'Player not found');
  const currentTurn = proposer.turn ?? 0;

  if (treatyType === 'war') {
    const existingTreaty = await TreatiesRepo.getPlayerTreaty(proposerId, recipientId);
    if (existingTreaty?.treatyType === 'war') {
      return ok({ accepted: false, treatyType, standingDelta: 0 });
    }
    const attackTargets = options.attackTargets ?? [];
    if (attackTargets.length > 0) {
      const validation = await validateAttackCampaignTargets(recipientId, attackTargets);
      if (!validation.ok) return fail(validation.status, validation.message);
    }
    return withTransaction(pool as unknown as PoolWithTransactions, async () => {
      const result = await applyWarDeclaration(proposerId, recipientId, currentTurn);
      if (attackTargets.length > 0) {
        const recorded = await recordAiAttackCampaign({
          proposerId,
          opponentId: recipientId,
          currentTurn,
          targets: attackTargets,
          status: 'active',
        });
        if (!recorded.ok) {
          return rollbackTransaction(fail(recorded.status, recorded.message));
        }
      }
      return ok({ accepted: true, treatyType, standingDelta: result.standingDelta });
    });
  }

  const existingTreaty = await TreatiesRepo.getPlayerTreaty(proposerId, recipientId);
  const proposalError = treatyProposalError(existingTreaty, treatyType);
  if (proposalError) return fail(400, proposalError);
  if (!canInitiateDiplomacy(proposer)) {
    return fail(403, 'Diplomatic Protocols (Sociology level 1) required');
  }

  const bundle = await buildSweetenerBundle(proposerId, recipientId, treatyType);
  await TreatiesRepo.setLastProposalTurn(proposerId, recipientId, currentTurn + 1);
  const standing = await DiplomaticStatesRepo.getStanding(recipientId, proposerId);
  const effectiveStanding = clampStanding(standing + bundle.value);
  const accepted = treatyOfferAcceptedDeterministically(
    effectiveStanding,
    treatyType,
    getPlayerTreatyThresholdFactor(proposer)
  );

  if (!accepted) {
    return ok({ accepted: false, treatyType, standingDelta: 0 });
  }

  const agreement = await applyTreatyAgreement(
    proposerId,
    recipientId,
    treatyType,
    bundle.sweeteners
  );
  if (!agreement.ok) return agreement;

  return ok({
    accepted: true,
    treatyType,
    standingDelta:
      treatyType === 'trade' || treatyType === 'joint_research'
        ? getTreatyFormationBonus(treatyType)
        : 0,
  });
}

/** Whether the recipient's attack orders would be cancelled by accepting this treaty. */
export function offerCancelsAttacks(treatyType: TreatyType): boolean {
  return treatyBlocksCombat(treatyType);
}

/** Expose treaty transition validation for counter-offer options. */
export function isValidCounterTreaty(
  currentTreaty: TreatyType | undefined,
  requested: TreatyType
): boolean {
  return requested !== 'war' && canOfferTreaty(currentTreaty, requested);
}

export { treatyStandingDeficit };
