import {
  canOfferTreaty,
  clampStanding,
  computeMeanNextLevelCost,
  computeSweetenerValue,
  getTreatyBreakingPenalty,
  getTreatyFormationBonus,
  getTreatyGoodwillTarget,
  normalizeSweeteners,
  planetCompensationValue,
  round2,
  standingDeltaFromCredits,
  standingDeltaFromTech,
  TREATY_GOODWILL_TURNS,
  treatyBlocksCombat,
  treatyCompensationDeficit,
  canInitiateDiplomacy,
  getPlayerTreatyThresholdFactor,
  treatyOfferAcceptedDeterministically,
  treatyStandingDeficit,
  type ProposerAssets,
  type SweetenerPlanetOption,
  type SweetenerTechOption,
  type TreatySweeteners,
  type TreatyType,
} from '@mooo/shared';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { grantTechToPlayer } from './techEffects.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { computeOpponentIncome, computeOpponentMaxLevels } from './playerStats.js';
import { cancelAttacksAgainst } from './treatyAttackCancellation.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export { computeSweetenerValue, normalizeSweeteners };

export interface ProposerAssetDetails extends ProposerAssets {
  recipientIncome: number;
}

export function isEmptySweeteners(sweeteners: TreatySweeteners): boolean {
  return (
    sweeteners.credits === 0 && sweeteners.techIds.length === 0 && sweeteners.planetIds.length === 0
  );
}

/**
 * List assets a proposer can transfer to a recipient in a treaty deal.
 * Excludes already-owned/shared techs, the homeworld, and the last owned planet.
 */
export async function listProposerAssets(
  giverId: number,
  recipientId: number
): Promise<ProposerAssetDetails> {
  const [giver, recipient, allTechs, giverTechIds, recipientTechIds, giverPlanets] =
    await Promise.all([
      PlayersRepo.getById(giverId),
      PlayersRepo.getById(recipientId),
      TechRepo.getAll(),
      PlayerTechsRepo.getPlayerTechs(giverId),
      PlayerTechsRepo.getPlayerTechs(recipientId),
      PlanetsRepo.getByOwner(giverId),
    ]);
  if (!giver) throw new Error(`Player ${giverId} not found`);
  if (!recipient) throw new Error(`Player ${recipientId} not found`);

  const [giverEntries, recipientEntries, recipientIncome, maxLevels] = await Promise.all([
    DiplomaticStatesRepo.getAllEntries(giverId),
    DiplomaticStatesRepo.getAllEntries(recipientId),
    computeOpponentIncome(recipientId, recipient),
    computeOpponentMaxLevels(recipientId, allTechs),
  ]);
  const sharedTechIds = new Set<number>([
    ...(giverEntries.get(recipientId)?.techsShared ?? []),
    ...(recipientEntries.get(giverId)?.techsShared ?? []),
  ]);
  const recipientTechSet = new Set(recipientTechIds);
  const meanCost = computeMeanNextLevelCost(allTechs, maxLevels);
  const techById = new Map(allTechs.map((t) => [t.id, t]));

  const techs: SweetenerTechOption[] = [];
  for (const techId of giverTechIds) {
    if (recipientTechSet.has(techId) || sharedTechIds.has(techId)) continue;
    const tech = techById.get(techId);
    if (!tech) continue;
    techs.push({
      id: tech.id,
      name: tech.name,
      cost: tech.cost,
      standingValue: standingDeltaFromTech(tech.cost, meanCost),
    });
  }
  techs.sort((a, b) => b.standingValue - a.standingValue || a.id - b.id);

  const maxPlanetsToGive = Math.max(0, giverPlanets.length - 1);
  const planetCandidates = giverPlanets
    .filter((planet) => planet.name !== giver.homeworld_name)
    .map((planet) => ({
      id: planet.id,
      name: planet.name ?? `Planet ${planet.id}`,
      population: planet.population ?? 0,
      standingValue: planetCompensationValue(
        planet.population ?? 0,
        recipientIncome,
        planet.special
      ),
    }));
  planetCandidates.sort((a, b) => a.standingValue - b.standingValue || a.id - b.id);
  const planets: SweetenerPlanetOption[] = planetCandidates.slice(0, maxPlanetsToGive);

  return {
    credits: Math.max(0, Math.floor(giver.credits ?? 0)),
    techs,
    planets,
    recipientIncome,
  };
}

export function validateSweeteners(
  assets: ProposerAssetDetails,
  sweetenersInput: TreatySweeteners
): string | null {
  const sweeteners = normalizeSweeteners(sweetenersInput);
  if (sweeteners.credits > assets.credits) {
    return `Cannot offer ${sweeteners.credits} credits (only ${assets.credits} available)`;
  }
  const techIds = new Set(assets.techs.map((t) => t.id));
  for (const techId of sweeteners.techIds) {
    if (!techIds.has(techId)) return `Technology ${techId} is not transferable`;
  }
  const planetIds = new Set(assets.planets.map((p) => p.id));
  for (const planetId of sweeteners.planetIds) {
    if (!planetIds.has(planetId)) return `Planet ${planetId} is not transferable`;
  }
  return null;
}

export interface SweetenerBundleBuild {
  sweeteners: TreatySweeteners;
  value: number;
  achievable: boolean;
  remainingDeficit: number;
}

function sweetenerValueWithCredits(
  assets: ProposerAssetDetails,
  existing: TreatySweeteners,
  credits: number
): number {
  return computeSweetenerValue(assets, { ...existing, credits });
}

/**
 * Extend an existing sweetener bundle with the cheapest additional assets
 * (credits first, then minimal-overpay techs, then lowest-value planets) until
 * its total standing value reaches `deficit`. Already selected assets are kept
 * and the combined value is recomputed so the credit-gift cap is respected.
 */
export function buildSweetenerBundleFromAssets(
  assets: ProposerAssetDetails,
  deficit: number,
  existingInput?: Partial<TreatySweeteners> | null
): SweetenerBundleBuild {
  const sweeteners = normalizeSweeteners(existingInput);
  if (deficit <= 0) {
    return {
      sweeteners,
      value: computeSweetenerValue(assets, sweeteners),
      achievable: true,
      remainingDeficit: 0,
    };
  }

  // Credits first (single gift cap at +10 standing). Binary-search the minimal
  // total credit amount so existing credits and the cap are accounted for.
  if (
    computeSweetenerValue(assets, sweeteners) < deficit &&
    assets.recipientIncome > 0 &&
    assets.credits > sweeteners.credits
  ) {
    if (sweetenerValueWithCredits(assets, sweeteners, assets.credits) >= deficit) {
      let lo = sweeteners.credits;
      let hi = assets.credits;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (sweetenerValueWithCredits(assets, sweeteners, mid) >= deficit) hi = mid;
        else lo = mid + 1;
      }
      sweeteners.credits = lo;
    } else {
      sweeteners.credits = assets.credits;
    }
  }

  // Techs next, picking the best fit to avoid excessive overpay.
  let remaining = round2(deficit - computeSweetenerValue(assets, sweeteners));
  if (remaining > 0) {
    const available = assets.techs
      .filter((t) => t.standingValue > 0 && !sweeteners.techIds.includes(t.id))
      .sort((a, b) => a.standingValue - b.standingValue || a.id - b.id);
    while (remaining > 0 && available.length > 0) {
      const sufficient = available.find((t) => t.standingValue >= remaining);
      const pick =
        sufficient ?? [...available].sort((a, b) => b.standingValue - a.standingValue)[0];
      sweeteners.techIds.push(pick.id);
      available.splice(available.indexOf(pick), 1);
      remaining = round2(deficit - computeSweetenerValue(assets, sweeteners));
    }
  }

  // Planets last, lowest standing value first.
  if (remaining > 0) {
    const available = assets.planets
      .filter((p) => p.standingValue > 0 && !sweeteners.planetIds.includes(p.id))
      .sort((a, b) => a.standingValue - b.standingValue || a.id - b.id);
    while (remaining > 0 && available.length > 0) {
      const pick = available.shift()!;
      sweeteners.planetIds.push(pick.id);
      remaining = round2(deficit - computeSweetenerValue(assets, sweeteners));
    }
  }

  const value = computeSweetenerValue(assets, sweeteners);
  return {
    sweeteners,
    value,
    achievable: value + 0.005 >= deficit,
    remainingDeficit: Math.max(0, round2(deficit - value)),
  };
}

/**
 * Build the cheapest (by standing gap) sweetener bundle from a proposer's assets.
 * Priority: credits, then techs (minimal overpay), then planets (lowest value first).
 */
export async function buildSweetenerBundle(
  giverId: number,
  recipientId: number,
  treatyType: TreatyType
): Promise<{ sweeteners: TreatySweeteners; value: number; deficit: number }> {
  const assets = await listProposerAssets(giverId, recipientId);
  const recipientStanding = await DiplomaticStatesRepo.getStanding(recipientId, giverId);
  const proposerStanding = await DiplomaticStatesRepo.getStanding(giverId, recipientId);
  const proposer = await PlayersRepo.getById(giverId);
  const thresholdFactor = proposer ? getPlayerTreatyThresholdFactor(proposer) : 1;
  const deficit = treatyCompensationDeficit(
    treatyType,
    recipientStanding,
    proposerStanding,
    thresholdFactor
  );
  if (deficit <= 0) {
    return { sweeteners: { credits: 0, techIds: [], planetIds: [] }, value: 0, deficit };
  }
  const built = buildSweetenerBundleFromAssets(assets, deficit);
  return { sweeteners: built.sweeteners, value: built.value, deficit };
}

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
        assets.recipientIncome,
        planet.special
      );
      await PlanetsRepo.update({
        ...planet,
        owner_id: recipientId,
        defense: 0,
        troops: 0,
      });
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

async function applyWarDeclaration(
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
  if (!canOfferTreaty(existingTreaty?.treatyType, treatyType)) {
    return fail(400, 'Cannot offer this treaty type given the current diplomatic state');
  }
  if (treatyType === 'trade' && existingTreaty?.tradeActive) {
    return fail(400, 'Trade agreement already active');
  }
  if (treatyType === 'joint_research' && existingTreaty?.jointResearchActive) {
    return fail(400, 'Joint research agreement already active');
  }

  const recipient = await PlayersRepo.getById(recipientId);
  if (!recipient) return fail(404, `Player ${recipientId} not found`);
  const currentTurn = recipient.turn ?? 0;

  if (treatyType === 'war') {
    await applyWarDeclaration(proposerId, recipientId, currentTurn);
    return ok({ cancelledAttacks: 0, sweetenerValue: 0, recipientSweetenerValue: 0 });
  }

  const normalized = normalizeSweeteners(sweeteners);
  if (!isEmptySweeteners(normalized)) {
    const assets = await listProposerAssets(proposerId, recipientId);
    const validationError = validateSweeteners(assets, normalized);
    if (validationError) return fail(400, validationError);
  }
  const normalizedRecipient = normalizeSweeteners(recipientSweeteners);
  if (!isEmptySweeteners(normalizedRecipient)) {
    const recipientAssets = await listProposerAssets(recipientId, proposerId);
    const validationError = validateSweeteners(recipientAssets, normalizedRecipient);
    if (validationError) return fail(400, validationError);
  }

  let cancelledAttacks = 0;
  let sweetenerValue = 0;
  let recipientSweetenerValue = 0;
  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    await TreatiesRepo.createOrReplace(
      proposerId,
      recipientId,
      treatyType,
      currentTurn + 1,
      currentTurn + 1
    );
    sweetenerValue = await applySweeteners(proposerId, recipientId, normalized, currentTurn + 1);
    recipientSweetenerValue = await applySweeteners(
      recipientId,
      proposerId,
      normalizedRecipient,
      currentTurn + 1
    );
    if (treatyBlocksCombat(treatyType)) {
      const proposer = await PlayersRepo.getById(proposerId);
      const target = getTreatyGoodwillTarget(
        treatyType,
        proposer ? getPlayerTreatyThresholdFactor(proposer) : 1
      );
      await TreatiesRepo.setGoodwill(proposerId, recipientId, target, TREATY_GOODWILL_TURNS);
      cancelledAttacks = await cancelAttacksAgainst(recipientId, proposerId);
    } else {
      const formationBonus = getTreatyFormationBonus(treatyType);
      if (formationBonus > 0) {
        await DiplomaticStatesRepo.modifyStanding(proposerId, recipientId, formationBonus);
        await DiplomaticStatesRepo.modifyStanding(recipientId, proposerId, formationBonus);
      }
    }
  });

  return ok({ cancelledAttacks, sweetenerValue, recipientSweetenerValue });
}

/**
 * Resolve an AI-to-AI (or all-AI trainer) treaty proposal with sweeteners.
 * Non-war offers are accepted probabilistically using effective standing
 * (standing + sweetener value); accepted offers apply the same agreement rules.
 */
export async function resolveAiTreatyOffer(
  proposerId: number,
  recipientId: number,
  treatyType: TreatyType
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
    const result = await applyWarDeclaration(proposerId, recipientId, currentTurn);
    return ok({ accepted: true, treatyType, standingDelta: result.standingDelta });
  }

  const existingTreaty = await TreatiesRepo.getPlayerTreaty(proposerId, recipientId);
  if (treatyType === 'trade' && existingTreaty?.tradeActive) {
    return fail(400, 'Trade agreement already active');
  }
  if (treatyType === 'joint_research' && existingTreaty?.jointResearchActive) {
    return fail(400, 'Joint research agreement already active');
  }
  if (!canOfferTreaty(existingTreaty?.treatyType, treatyType)) {
    return fail(400, 'Cannot offer this treaty type given the current diplomatic state');
  }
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

/** Compute the maximum sweetener value this proposer can still transfer to a recipient. */
export async function totalSweetenerCapacity(
  giverId: number,
  recipientId: number
): Promise<number> {
  const assets = await listProposerAssets(giverId, recipientId);
  let total = standingDeltaFromCredits(assets.credits, assets.recipientIncome);
  for (const tech of assets.techs) total += tech.standingValue;
  for (const planet of assets.planets) total += planet.standingValue;
  return round2(total);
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
