import {
  canOfferTreaty,
  computeMeanNextLevelCost,
  computeSweetenerValue,
  getPlayerTreatyThresholdFactor,
  normalizeSweeteners,
  planetCompensationValue,
  round2,
  standingDeltaFromCredits,
  standingDeltaFromTech,
  treatyCompensationDeficit,
  type ProposerAssets,
  type SweetenerPlanetOption,
  type SweetenerTechOption,
  type TreatySweeteners,
  type TreatyType,
} from '@mooo/shared';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { computeOpponentIncome, computeOpponentMaxLevels } from './playerStats.js';

export interface ProposerAssetDetails extends ProposerAssets {
  recipientIncome: number;
}

export function isEmptySweeteners(sweeteners: TreatySweeteners): boolean {
  return (
    sweeteners.credits === 0 && sweeteners.techIds.length === 0 && sweeteners.planetIds.length === 0
  );
}

/** Shared treaty transition preconditions for all offer/accept/AI paths. */
export function treatyProposalError(
  existingTreaty:
    | {
        treatyType?: TreatyType | null;
        tradeActive?: boolean | null;
        jointResearchActive?: boolean | null;
      }
    | null
    | undefined,
  treatyType: TreatyType
): string | null {
  if (treatyType === 'trade' && existingTreaty?.tradeActive) {
    return 'Trade agreement already active';
  }
  if (treatyType === 'joint_research' && existingTreaty?.jointResearchActive) {
    return 'Joint research agreement already active';
  }
  if (!canOfferTreaty(existingTreaty?.treatyType ?? undefined, treatyType)) {
    return 'Cannot offer this treaty type given the current diplomatic state';
  }
  return null;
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
        planet.max_pop,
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
