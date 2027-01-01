import {
  getTreatyBreakingPenalty,
  getPlayerTreatyThresholdFactor,
  getTreatyFormationBonus,
  getTreatyGoodwillTarget,
  normalizeSweeteners,
  planetCompensationValue,
  round2,
  standingDeltaFromCredits,
  TREATY_GOODWILL_TURNS,
  treatyBlocksCombat,
  type TreatySweeteners,
  type TreatyType,
} from '@mooo/shared';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { grantTechToPlayer } from './techEffects.js';
import { cancelAttacksAgainst, clearStaleStarAttackOrders } from './treatyAttackCancellation.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';
import {
  isEmptySweeteners,
  listProposerAssets,
  treatyProposalError,
  validateSweeteners,
} from './treatyAssets.js';

/**
 * Transfer a sweetener bundle from giver to recipient and apply its standing
 * effects. Caller is expected to have validated the bundle against assets.
 */
export async function applySweeteners(
  giverId: number,
  recipientId: number,
  sweetenersInput: TreatySweeteners,
  turnNumber: number
): Promise<number> {
  const sweeteners = normalizeSweeteners(sweetenersInput);
  if (isEmptySweeteners(sweeteners)) return 0;
  const assets = await listProposerAssets(giverId, recipientId);
  const validationError = validateSweeteners(assets, sweeteners);
  if (validationError) throw new Error(validationError);

  return withTransaction(pool as unknown as PoolWithTransactions, async () => {
    let totalValue = 0;

    if (sweeteners.credits > 0) {
      const spend = await PlayersRepo.trySpendCredits(giverId, sweeteners.credits);
      if (!spend.ok) throw new Error('Proposer has insufficient credits');
      await PlayersRepo.adjustCredits(recipientId, sweeteners.credits);
      const delta = standingDeltaFromCredits(sweeteners.credits, assets.recipientIncome);
      if (delta > 0) {
        await DiplomaticStatesRepo.modifyStanding(recipientId, giverId, delta);
        totalValue += delta;
      }
    }

    const techsById = new Map(assets.techs.map((t) => [t.id, t]));
    for (const techId of sweeteners.techIds) {
      const tech = techsById.get(techId);
      if (!tech) throw new Error(`Technology ${techId} is not transferable`);
      const techDef = await TechRepo.getById(techId);
      if (!techDef) throw new Error(`Technology ${techId} is not transferable`);
      await grantTechToPlayer(recipientId, techDef);
      await DiplomaticStatesRepo.markTechShared(giverId, recipientId, techId);
      if (tech.standingValue > 0) {
        await DiplomaticStatesRepo.modifyStanding(recipientId, giverId, tech.standingValue);
        totalValue += tech.standingValue;
      }
    }

    const planetOptions = new Map(assets.planets.map((p) => [p.id, p]));
    for (const planetId of sweeteners.planetIds) {
      if (!planetOptions.has(planetId)) throw new Error(`Planet ${planetId} is not transferable`);
      const planet = await PlanetsRepo.getById(planetId);
      if (!planet || planet.owner_id !== giverId) {
        throw new Error(`Planet ${planetId} is no longer owned by the proposer`);
      }
      const giverPlanets = await PlanetsRepo.getByOwner(giverId);
      if (giverPlanets.length <= 1) {
        throw new Error('Proposer cannot give away its last planet');
      }
      const giver = await PlayersRepo.getById(giverId);
      if (giver && planet.name === giver.homeworld_name) {
        throw new Error('Proposer cannot give away its homeworld');
      }
      const value = planetCompensationValue(
        planet.population ?? 0,
        planet.max_pop,
        assets.recipientIncome,
        planet.special
      );
      await PlanetsRepo.update({
        ...planet,
        owner_id: recipientId,
        defense: 0,
        troops: 0,
      });
      await clearStaleStarAttackOrders(planet.star_id, giverId);
      const queueItems = await ShipBuildQueueRepo.getByPlanet(planet.id);
      for (const item of queueItems) {
        await ShipBuildQueueRepo.deleteById(item.id);
      }
      await ExploredStarsRepo.markExplored(recipientId, [planet.star_id]);
      if (value > 0) {
        await DiplomaticStatesRepo.modifyStanding(recipientId, giverId, value);
        totalValue += value;
      }
    }

    if (totalValue > 0) {
      await TreatiesRepo.setStandingImprovedTurn(giverId, recipientId, turnNumber);
    }
    return round2(totalValue);
  });
}

export async function applyWarDeclaration(
  proposerId: number,
  recipientId: number,
  currentTurn: number
): Promise<{ standingDelta: number }> {
  const existingTreaty = await TreatiesRepo.getPlayerTreaty(proposerId, recipientId);
  await TreatiesRepo.createOrReplace(
    proposerId,
    recipientId,
    'war',
    currentTurn + 1,
    currentTurn + 1
  );
  await TreatiesRepo.clearGoodwill(proposerId, recipientId);
  let standingDelta = 0;
  const oppStandingTowardPlayer = await DiplomaticStatesRepo.getStanding(recipientId, proposerId);
  const warPenalty = -Math.max(0, Math.floor((oppStandingTowardPlayer + 50) / 2));
  if (warPenalty < 0) {
    await DiplomaticStatesRepo.modifyStanding(proposerId, recipientId, warPenalty);
    await DiplomaticStatesRepo.modifyStanding(recipientId, proposerId, warPenalty);
    standingDelta += warPenalty;
  }
  if (existingTreaty?.tradeActive) {
    const tradePenalty = getTreatyBreakingPenalty('trade');
    await DiplomaticStatesRepo.modifyStanding(proposerId, recipientId, tradePenalty);
    await DiplomaticStatesRepo.modifyStanding(recipientId, proposerId, tradePenalty);
    standingDelta += tradePenalty;
  }
  if (existingTreaty?.jointResearchActive) {
    const researchPenalty = getTreatyBreakingPenalty('joint_research');
    await DiplomaticStatesRepo.modifyStanding(proposerId, recipientId, researchPenalty);
    await DiplomaticStatesRepo.modifyStanding(recipientId, proposerId, researchPenalty);
    standingDelta += researchPenalty;
  }
  return { standingDelta };
}

/**
 * Finalize an accepted non-war treaty agreement: create the treaty, apply
 * sweeteners, cancel the recipient's attacks when combat is blocked, and start
 * the goodwill ramp/lock for combat-blocking treaties.
 */
export async function applyTreatyAgreement(
  proposerId: number,
  recipientId: number,
  treatyType: TreatyType,
  sweeteners: TreatySweeteners,
  recipientSweeteners?: Partial<TreatySweeteners> | null
): Promise<
  ServiceResult<{
    cancelledAttacks: number;
    sweetenerValue: number;
    recipientSweetenerValue: number;
  }>
> {
  const existingTreaty = await TreatiesRepo.getPlayerTreaty(proposerId, recipientId);
  const proposalError = treatyProposalError(existingTreaty, treatyType);
  if (proposalError) return fail(400, proposalError);

  const result = await finalizeAcceptedAgreement(proposerId, recipientId, treatyType, {
    sweeteners,
    recipientSweeteners,
    combatPolicy: 'goodwill',
    allowRecipientSweeteners: true,
  });
  if (!result.ok) return result;
  return ok({
    cancelledAttacks: result.data.cancelledAttacks,
    sweetenerValue: result.data.sweetenerValue,
    recipientSweetenerValue: result.data.recipientSweetenerValue,
  });
}

export interface AcceptedAgreementOptions {
  sweeteners: TreatySweeteners;
  recipientSweeteners?: Partial<TreatySweeteners> | null;
  /** 'goodwill' applies goodwill + attack cancellation for combat-blocking treaties;
   * 'formation' always applies the formation-standing bonus (human offer path). */
  combatPolicy: 'goodwill' | 'formation';
  allowRecipientSweeteners?: boolean;
  /** Optional turn override; defaults to the recipient's current turn. */
  currentTurn?: number;
}

export interface AcceptedAgreementResult {
  cancelledAttacks: number;
  sweetenerValue: number;
  recipientSweetenerValue: number;
  formationBonus: number;
}

/**
 * Single accepted-agreement write path. Policy differences between human
 * offers and negotiated/AI agreements are explicit options.
 */
export async function finalizeAcceptedAgreement(
  proposerId: number,
  recipientId: number,
  treatyType: TreatyType,
  options: AcceptedAgreementOptions
): Promise<ServiceResult<AcceptedAgreementResult>> {
  const recipient = await PlayersRepo.getById(recipientId);
  if (!recipient) return fail(404, `Player ${recipientId} not found`);
  const currentTurn = options.currentTurn ?? recipient.turn ?? 0;

  if (treatyType === 'war') {
    await withTransaction(pool as unknown as PoolWithTransactions, () =>
      applyWarDeclaration(proposerId, recipientId, currentTurn)
    );
    return ok({
      cancelledAttacks: 0,
      sweetenerValue: 0,
      recipientSweetenerValue: 0,
      formationBonus: 0,
    });
  }

  const normalized = normalizeSweeteners(options.sweeteners);
  if (!isEmptySweeteners(normalized)) {
    const assets = await listProposerAssets(proposerId, recipientId);
    const validationError = validateSweeteners(assets, normalized);
    if (validationError) return fail(400, validationError);
  }
  const normalizedRecipient = options.allowRecipientSweeteners
    ? normalizeSweeteners(options.recipientSweeteners)
    : normalizeSweeteners(null);
  if (!isEmptySweeteners(normalizedRecipient)) {
    const recipientAssets = await listProposerAssets(recipientId, proposerId);
    const validationError = validateSweeteners(recipientAssets, normalizedRecipient);
    if (validationError) return fail(400, validationError);
  }

  let cancelledAttacks = 0;
  let sweetenerValue = 0;
  let recipientSweetenerValue = 0;
  let formationBonus = 0;
  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    await TreatiesRepo.createOrReplace(
      proposerId,
      recipientId,
      treatyType,
      currentTurn + 1,
      currentTurn + 1
    );
    sweetenerValue = await applySweeteners(proposerId, recipientId, normalized, currentTurn + 1);
    if (!isEmptySweeteners(normalizedRecipient)) {
      recipientSweetenerValue = await applySweeteners(
        recipientId,
        proposerId,
        normalizedRecipient,
        currentTurn + 1
      );
    }
    if (options.combatPolicy === 'goodwill' && treatyBlocksCombat(treatyType)) {
      const proposer = await PlayersRepo.getById(proposerId);
      const target = getTreatyGoodwillTarget(
        treatyType,
        proposer ? getPlayerTreatyThresholdFactor(proposer) : 1
      );
      const [proposerStanding, recipientStanding] = await Promise.all([
        DiplomaticStatesRepo.getStanding(proposerId, recipientId),
        DiplomaticStatesRepo.getStanding(recipientId, proposerId),
      ]);
      const proposerGap = Math.max(0, round2(target - proposerStanding));
      const recipientGap = Math.max(0, round2(target - recipientStanding));
      await TreatiesRepo.setGoodwill(
        proposerId,
        recipientId,
        target,
        TREATY_GOODWILL_TURNS,
        proposerGap,
        recipientGap
      );
      cancelledAttacks = await cancelAttacksAgainst(recipientId, proposerId);
    } else {
      formationBonus = getTreatyFormationBonus(treatyType);
      if (formationBonus > 0) {
        await DiplomaticStatesRepo.modifyStanding(proposerId, recipientId, formationBonus);
        await DiplomaticStatesRepo.modifyStanding(recipientId, proposerId, formationBonus);
      }
    }
  });

  return ok({
    cancelledAttacks,
    sweetenerValue,
    recipientSweetenerValue,
    formationBonus,
  });
}
