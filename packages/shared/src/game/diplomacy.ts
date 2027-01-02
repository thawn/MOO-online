/**
 * Pure functions for the diplomacy standing system.
 * Standing score range: [-100, 100].
 * Derived state:
 *   standing >= 0    → 'peace'
 *   standing < 0, >= -30  → 'alert'
 *   standing < -30  → 'war'
 *
 * Treaty types and mechanics.
 */

import type { BattleResult, GroundBattleResult } from '../types/ship.js';
import type { ProposerAssets, TreatySweeteners, TreatyType, WarState } from '../types/api.js';
import type { Tech, TechCategory, PlayerMaxTechLevels } from '../types/tech.js';
import { getCategoryLevelCost, getMaxLevelForCategory } from './research.js';
import {
  PLANET_SPECIAL_MULTIPLIERS,
  TREATY_THRESHOLDS,
  TREATY_BREAKING_PENALTY,
  TREATY_FORMATION_BONUS,
  TREATY_SIGMOID_STEEPNESS,
  TREATY_COUNTER_TARGET_PROBABILITY,
  TREATY_COUNTER_OFFER_THRESHOLD_OFFSET,
  TREATY_COOLDOWN_TURNS,
  DIPLOMACY_STANDING_MIN,
  DIPLOMACY_STANDING_MAX,
  DIPLOMACY_ALERT_THRESHOLD,
  DIPLOMACY_CREDIT_STANDING_CAP,
  DIPLOMACY_CREDIT_STANDING_SLOPE,
  DIPLOMACY_RESEARCH_STANDING_SLOPE,
  DIPLOMACY_TECH_STANDING_FALLBACK_DIVISOR,
  DIPLOMACY_TECH_STANDING_FALLBACK_MIN,
  DIPLOMACY_TRADE_OFFER_BASE,
  DIPLOMACY_TRADE_OFFER_SCALE,
  DIPLOMACY_PASSIVE_DECAY_RATE,
  DIPLOMACY_TRIBUTE_IMMEDIATE_SHARE,
  DIPLOMACY_TRIBUTE_BREAK_MULTIPLIER,
  DIPLOMACY_PLANET_POP_VALUE,
  DIPLOMACY_PLANET_UNUSED_POP_FACTOR,
  DIPLOMACY_PROBABILITY_MIN,
  DIPLOMACY_PROBABILITY_MAX,
  DIPLOMACY_JOINT_ATTACK_BONUS,
} from '../config/generatedConstants.js';
import { TECH_CATEGORIES } from '../config/generatedConstants.js';
import { colonyShipCreditValue, ppToCredits } from './credits.js';
import { applyTreatyThresholdFactor } from './sociology.js';

/** Round to 2 decimal places. */
export function round2(n: number): number {
  const rounded = Math.round(n * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/** Clamp a standing value to [-100, 100]. */
export function clampStanding(value: number): number {
  return Math.max(DIPLOMACY_STANDING_MIN, Math.min(DIPLOMACY_STANDING_MAX, value));
}

/** Derive the diplomatic state label from a numeric standing score. */
export function stateFromStanding(standing: number): WarState {
  if (standing >= 0) return 'peace';
  if (standing >= DIPLOMACY_ALERT_THRESHOLD) return 'alert';
  return 'war';
}

/**
 * Standing delta from sending credits.
 * The gift is measured against the opponent's income per turn. One full income/turn = +2 standing.
 * Minimum 0 (negligible gifts or zero income have no effect), maximum 10.
 */
export function standingDeltaFromCredits(amount: number, opponentIncomePerTurn: number): number {
  if (!opponentIncomePerTurn) return 0;
  return Math.min(
    DIPLOMACY_CREDIT_STANDING_CAP,
    round2((amount / opponentIncomePerTurn) * DIPLOMACY_CREDIT_STANDING_SLOPE)
  );
}

/**
 * Uncapped planning-only standing equivalent of a credit amount. Uses the same
 * 1 income/turn = 2 standing slope as standingDeltaFromCredits, but does not
 * apply the single-gift cap so large fleet/trade costs are not flattened.
 */
export function standingValueOfCredits(amount: number, incomePerTurn: number): number {
  if (!incomePerTurn) return 0;
  return round2((amount / incomePerTurn) * DIPLOMACY_CREDIT_STANDING_SLOPE);
}

/** Uncapped planning-only standing equivalent of production-point value. */
export function standingValueOfPp(pp: number, incomePerTurn: number): number {
  return standingValueOfCredits(ppToCredits(pp), incomePerTurn);
}

/**
 * Standing delta from sharing/trading a tech.
 * `cost` is the "effective cost" — for sharing it's the tech cost,
 * for trading it's the offer tech cost minus the required offer based on standing.
 */
export function standingValueOfResearch(
  researchPoints: number,
  meanOpponentResearchCost: number
): number {
  if (meanOpponentResearchCost <= 0 || researchPoints <= 0) return 0;
  return round2((DIPLOMACY_RESEARCH_STANDING_SLOPE * researchPoints) / meanOpponentResearchCost);
}

/** Standing delta from research points, using the same value per point as tech gifts. */
export function standingDeltaFromResearch(
  researchPoints: number,
  meanOpponentResearchCost: number
): number {
  if (researchPoints <= 0 || meanOpponentResearchCost <= 0) return 0;
  return Math.min(
    DIPLOMACY_CREDIT_STANDING_CAP,
    Math.max(0, standingValueOfResearch(researchPoints, meanOpponentResearchCost))
  );
}

export function standingDeltaFromTech(techCost: number, meanOpponentResearchCost: number): number {
  if (meanOpponentResearchCost <= 0) {
    return Math.min(
      DIPLOMACY_CREDIT_STANDING_CAP,
      Math.max(
        DIPLOMACY_TECH_STANDING_FALLBACK_MIN,
        round2(techCost / DIPLOMACY_TECH_STANDING_FALLBACK_DIVISOR)
      )
    );
  }
  return Math.min(
    DIPLOMACY_CREDIT_STANDING_CAP,
    Math.max(0, round2((DIPLOMACY_RESEARCH_STANDING_SLOPE * techCost) / meanOpponentResearchCost))
  );
}

/**
 * Average research cost for the opponent's next level in each category.
 * If a category is maxed out (no next level), its cost contribution is 0.
 * Skips categories with cost 0. If all are 0, returns mean of level-1 costs as fallback.
 */
export function computeMeanNextLevelCost(
  allTechs: Tech[],
  opponentMaxLevels: PlayerMaxTechLevels
): number {
  const categories: readonly TechCategory[] = TECH_CATEGORIES;
  let sum = 0;
  let count = 0;

  for (const cat of categories) {
    const maxForCat = getMaxLevelForCategory(allTechs, cat);
    const nextLevel = (opponentMaxLevels[cat] ?? 0) + 1;
    if (nextLevel <= maxForCat && nextLevel > 1) {
      const cost = getCategoryLevelCost(allTechs, cat, nextLevel);
      if (cost > 0) {
        sum += cost;
        count++;
      }
    }
  }

  if (count === 0) {
    // Fallback: use level-1 costs
    sum = 0;
    count = 0;
    for (const cat of categories) {
      const cost = getCategoryLevelCost(allTechs, cat, 1);
      sum += cost;
      count++;
    }
  }

  return count > 0 ? sum / count : 0;
}

/**
 * Compute standing delta for a tech trade.
 * askedTechCost: cost of the tech the player is asking for.
 * offeredTechCost: cost of the tech the player is offering.
 * Standing closer to the opponent lowers the required offer.
 * If tradeDelta >= 0, the opponent accepts without credit sweetener.
 */
export function computeTradeStandingDelta(
  askedTechCost: number,
  offeredTechCost: number,
  standing: number,
  meanOpponentResearchCost: number
): number {
  const requiredOfferTechRP =
    ((DIPLOMACY_TRADE_OFFER_BASE - standing) / DIPLOMACY_TRADE_OFFER_SCALE) * askedTechCost;
  const effectiveCost = offeredTechCost - requiredOfferTechRP;
  return standingDeltaFromTech(effectiveCost, meanOpponentResearchCost);
}

/**
 * Standing penalty based on a player's own losses in PP (production points),
 * treated as the negative equivalent of a credit donation scaled by income.
 */
export function combatStandingPenalty(myPp: number, income: number): number {
  if (myPp === 0) return 0;
  const creditsLost = ppToCredits(myPp);
  return standingDeltaFromCredits(creditsLost, income);
}

/** Bonus for attacking a common enemy: +3 per battle. */
export function jointAttackBonus(): number {
  return DIPLOMACY_JOINT_ATTACK_BONUS;
}

/** Passive decay toward 0 — 1% per turn. */
export function passiveDecay(standing: number): number {
  return round2(standing * DIPLOMACY_PASSIVE_DECAY_RATE);
}

/**
 * When combat occurs, force standing to at least -30 (war threshold).
 * Also applies the combat-specific penalty on top.
 */
export function applyCombatStanding(standing: number, penalty: number): number {
  const combatValue = standing - penalty;
  return round2(clampStanding(Math.max(combatValue, -100)));
}

/**
 * Compute tribute standing split.
 * `totalDelta = standingDeltaFromCredits(amountPerTurn * duration, opponentIncome)` — treats
 * the full tribute as one lump sum to get the same standing as a direct credit gift.
 * 30% of `totalDelta` is applied immediately on agreement creation.
 * 70% is spread evenly over the `duration` turns, remainder goes to the last turn.
 * Returns `{ immediateDelta, perTurnDelta, totalDelta }` where:
 *   `immediateDelta + perTurnDelta * (duration - 1) + perTurnDelta + remainder = totalDelta`
 * The caller should apply `immediateDelta` upfront, then `perTurnDelta` each turn,
 * plus `(totalDelta - immediateDelta - perTurnDelta * duration)` on the final turn.
 */
export function computeTributeStandingSplit(
  amountPerTurn: number,
  duration: number,
  opponentIncome: number
): { immediateDelta: number; perTurnDelta: number; totalDelta: number; perTurnCredits: number } {
  const totalAmount = amountPerTurn * duration;
  const totalDelta = standingDeltaFromCredits(totalAmount, opponentIncome);
  const immediateDelta = round2(totalDelta * DIPLOMACY_TRIBUTE_IMMEDIATE_SHARE);
  const remainingCents = Math.round(round2(totalDelta - immediateDelta) * 100);
  const perTurnDelta = Math.floor(remainingCents / duration) / 100;
  // Remainder goes to last turn (remaining70 - perTurnDelta * duration), computed at application time.
  return {
    immediateDelta,
    perTurnDelta,
    totalDelta,
    perTurnCredits: amountPerTurn,
  };
}

/**
 * Compute the standing delta for the final turn of a tribute to account for rounding remainder.
 * Returns the extra delta to add on the last (turns_remaining == 1) turn.
 */
export function computeTributeLastTurnRemainder(
  totalDelta: number,
  immediateDelta: number,
  perTurnDelta: number,
  duration: number
): number {
  const remaining70 = totalDelta - immediateDelta;
  return round2(remaining70 - perTurnDelta * duration);
}

/**
 * Compute the break penalty for a tribute.
 * Penalty = -2 * standing_applied_so_far (twice the cumulative gain, negative).
 */
export function computeTributeBreakPenalty(standingAppliedSoFar: number): number {
  if (standingAppliedSoFar === 0) return 0;
  return round2(-DIPLOMACY_TRIBUTE_BREAK_MULTIPLIER * standingAppliedSoFar);
}

/**
 * Compute the PP loss for a specific player in a battle.
 * Only counts that player's own losses — damage taken or ships lost.
 */
export function computePlayerPpLost(
  battle: BattleResult | GroundBattleResult,
  playerId: number
): number {
  if ('battleType' in battle && battle.battleType === 'ground') {
    return computeGroundPpLost(battle, playerId);
  }
  return computeSpacePpLost(battle as BattleResult, playerId);
}

function computeSpacePpLost(battle: BattleResult, playerId: number): number {
  const isAttacker = battle.attackerOwnerId === playerId;

  if (battle.rounds.length === 0) {
    // Surrender encounter — no combat rounds.
    // Surrendered ships are treated as a gift, not a loss; only destroyed unarmed ships count.
    if (battle.winnerOwnerId === null || battle.winnerOwnerId === playerId) {
      return 0;
    }
    const destroyedShips = battle.destroyedUnarmedShips?.length ?? 0;
    return destroyedShips * 100;
  }

  // Regular armed-vs-armed combat.
  // Attacker's damage taken = sum of defenderDamageDealt (damage defender dealt to attacker).
  // Defender's damage taken = sum of attackerDamageDealt (damage attacker dealt to defender).
  return battle.rounds.reduce((sum, r) => {
    return sum + (isAttacker ? r.defenderDamageDealt : r.attackerDamageDealt);
  }, 0);
}

function computeGroundPpLost(battle: GroundBattleResult, playerId: number): number {
  const isAttacker = battle.attackerOwnerId === playerId;
  return battle.rounds.reduce((sum, r) => {
    return sum + (isAttacker ? r.defenderDamageDealt : r.attackerDamageDealt);
  }, 0);
}

// ── Treaty types ───────────────────────────────────────────────────────────

/** Treaty hierarchy from worst to best, excluding independent agreements. */
export const TREATY_HIERARCHY: readonly TreatyType[] = [
  'war',
  'ceasefire',
  'peace',
  'non_aggression',
  'mutual_defense',
  'alliance',
] as const;

/** All valid treaty type values in hierarchical order, including independent agreements. */
export const TREATY_TYPES: readonly TreatyType[] = [
  ...TREATY_HIERARCHY.slice(0, 3),
  'trade',
  'joint_research',
  ...TREATY_HIERARCHY.slice(3),
];

/** Independent agreements coexist with the primary treaty and each other. */
export const INDEPENDENT_AGREEMENT_TYPES = ['trade', 'joint_research'] as const;
export type IndependentAgreementType = (typeof INDEPENDENT_AGREEMENT_TYPES)[number];

export function isIndependentAgreement(
  treatyType: TreatyType | undefined
): treatyType is IndependentAgreementType {
  return treatyType === 'trade' || treatyType === 'joint_research';
}

/** Human-readable names for treaty types. */

/** Cooldown turns between treaty proposals for the same player pair. */
export { TREATY_GOODWILL_TURNS } from '../config/generatedConstants.js';
export {
  TREATY_COOLDOWN_TURNS,
  TREATY_COUNTER_TARGET_PROBABILITY,
  TREATY_COUNTER_OFFER_THRESHOLD_OFFSET,
};

/** Treaty acceptance threshold per treaty type. */
export { TREATY_THRESHOLDS } from '../config/generatedConstants.js';

/** Treaty breaking penalty per treaty type. */
export { TREATY_BREAKING_PENALTY } from '../config/generatedConstants.js';

/**
 * Compute the probability that a treaty offer is accepted based on standing.
 * Uses a sigmoid curve: 1 / (1 + exp(-k * (standing - threshold))).
 * At the threshold the probability is 50%.
 */
export function treatyAcceptanceProbability(
  standing: number,
  treatyType: TreatyType,
  thresholdFactor = 1
): number {
  const threshold = getTreatyThreshold(treatyType, thresholdFactor);
  const z = TREATY_SIGMOID_STEEPNESS * (standing - threshold);
  const prob = 1 / (1 + Math.exp(-z));
  return Math.max(DIPLOMACY_PROBABILITY_MIN, Math.min(DIPLOMACY_PROBABILITY_MAX, prob));
}

/** Normalize a sweetener payload to positive integer credits and unique IDs. */
export function normalizeSweeteners(
  sweeteners?: Partial<TreatySweeteners> | null
): TreatySweeteners {
  const credits = Number(sweeteners?.credits ?? 0);
  return {
    credits: Number.isFinite(credits) && credits > 0 ? Math.floor(credits) : 0,
    techIds: Array.isArray(sweeteners?.techIds)
      ? [
          ...new Set(
            sweeteners!.techIds.filter((id): id is number => Number.isInteger(id) && id > 0)
          ),
        ]
      : [],
    planetIds: Array.isArray(sweeteners?.planetIds)
      ? [
          ...new Set(
            sweeteners!.planetIds.filter((id): id is number => Number.isInteger(id) && id > 0)
          ),
        ]
      : [],
  };
}

/** Standing value of a sweetener bundle given the giver's transferable assets. */
export function computeSweetenerValue(
  assets: ProposerAssets,
  sweetenersInput: TreatySweeteners
): number {
  const sweeteners = normalizeSweeteners(sweetenersInput);
  let value = standingDeltaFromCredits(sweeteners.credits, assets.recipientIncome);
  const techsById = new Map(assets.techs.map((t) => [t.id, t]));
  for (const techId of sweeteners.techIds) {
    value += techsById.get(techId)?.standingValue ?? 0;
  }
  const planetsById = new Map(assets.planets.map((p) => [p.id, p]));
  for (const planetId of sweeteners.planetIds) {
    value += planetsById.get(planetId)?.standingValue ?? 0;
  }
  return round2(value);
}

/** Acceptance probability after adding sweetener standing value to standing. */
export function treatyAcceptanceWithSweeteners(
  standing: number,
  treatyType: TreatyType,
  sweetenerValue: number,
  thresholdFactor = 1
): number {
  return treatyAcceptanceProbability(
    clampStanding(standing + sweetenerValue),
    treatyType,
    thresholdFactor
  );
}

/** Standing needed to reach a target acceptance probability (inverse sigmoid). */
export function treatyStandingForProbability(
  probability: number,
  treatyType: TreatyType,
  thresholdFactor = 1
): number {
  const clamped = Math.max(
    DIPLOMACY_PROBABILITY_MIN,
    Math.min(DIPLOMACY_PROBABILITY_MAX, probability)
  );
  const logit = Math.log(clamped / (1 - clamped));
  const raw = getTreatyThreshold(treatyType, thresholdFactor) + logit / TREATY_SIGMOID_STEEPNESS;
  return Math.ceil(raw * 100 - 1e-9) / 100;
}

/** Remaining treaty proposal cooldown turns. */
export function treatyProposalCooldownRemaining(
  currentTurn: number,
  lastProposalTurn: number | undefined
): number {
  if (lastProposalTurn === undefined || lastProposalTurn <= 0) return 0;
  return Math.max(0, TREATY_COOLDOWN_TURNS - (currentTurn - lastProposalTurn));
}

/**
 * Check if a treaty would be accepted based on standing and a random roll.
 */
export function treatyOfferAccepted(
  standing: number,
  treatyType: TreatyType,
  thresholdFactor = 1
): boolean {
  const prob = treatyAcceptanceProbability(standing, treatyType, thresholdFactor);
  return Math.random() < prob;
}

/**
 * Probability that the AI offers a counter-proposal after rejecting a player
 * treaty offer. Uses the same sigmoid as acceptance but lowers the threshold
 * by TREATY_COUNTER_OFFER_THRESHOLD_OFFSET, so an offer at the acceptance
 * threshold has a ~95% chance of receiving a counter-offer.
 */
export function aiCounterOfferProbability(
  standing: number,
  treatyType: TreatyType,
  thresholdFactor = 1
): number {
  return treatyAcceptanceProbability(
    clampStanding(standing + TREATY_COUNTER_OFFER_THRESHOLD_OFFSET),
    treatyType,
    thresholdFactor
  );
}

/** Roll whether the AI offers a counter-proposal after rejecting a player offer. */
export function aiCounterOfferOffered(
  standing: number,
  treatyType: TreatyType,
  thresholdFactor = 1
): boolean {
  return Math.random() < aiCounterOfferProbability(standing, treatyType, thresholdFactor);
}

/**
 * Deterministic acceptance for AI-to-AI agreements: accept exactly when
 * standing reaches the treaty threshold. Keeps AI diplomacy reproducible and
 * prevents repeated random re-rolls of the same decision.
 */
export function treatyOfferAcceptedDeterministically(
  standing: number,
  treatyType: TreatyType,
  thresholdFactor = 1
): boolean {
  return standing >= getTreatyThreshold(treatyType, thresholdFactor);
}

/**
 * Get the standing penalty for breaking a treaty.
 * War cannot be broken (returns 0, caller should handle this).
 */
export function getTreatyBreakingPenalty(treatyType: TreatyType): number {
  return TREATY_BREAKING_PENALTY[treatyType];
}

/** Get the standing bonus for forming a treaty. */
export function getTreatyFormationBonus(treatyType: TreatyType): number {
  return TREATY_FORMATION_BONUS[treatyType];
}

/** Get the acceptance threshold for a treaty type. */
export function getTreatyThreshold(treatyType: TreatyType, thresholdFactor = 1): number {
  return applyTreatyThresholdFactor(TREATY_THRESHOLDS[treatyType], thresholdFactor);
}

/** Standing target reached at the end of an accepted AI treaty's goodwill ramp. */
export function getTreatyGoodwillTarget(treatyType: TreatyType, thresholdFactor = 1): number {
  return getTreatyThreshold(treatyType, thresholdFactor) + TREATY_FORMATION_BONUS[treatyType];
}

/** Whether a treaty prevents combat and can therefore halt ongoing attacks. */
export function treatyBlocksCombat(treatyType: TreatyType | undefined): boolean {
  return treatyType !== undefined && !treatyAllowsCombat(treatyType);
}

/** Standing gap to a treaty's acceptance threshold (0 when already acceptable). */
export function treatyStandingDeficit(
  treatyType: TreatyType,
  standing: number,
  thresholdFactor = 1
): number {
  return Math.max(0, round2(getTreatyThreshold(treatyType, thresholdFactor) - standing));
}

/**
 * Standing gap to bridge with a treaty sweetener bundle. For peace, also covers
 * the gap from either side's standing up to the peace recovery target so an AI
 * that damaged relations offers reparations and relations can recover to neutral.
 */
export function treatyCompensationDeficit(
  treatyType: TreatyType,
  recipientStanding: number,
  proposerStanding: number = recipientStanding,
  thresholdFactor = 1
): number {
  const acceptanceDeficit = treatyStandingDeficit(treatyType, recipientStanding, thresholdFactor);
  if (treatyType !== 'peace') return acceptanceDeficit;
  const target = getTreatyGoodwillTarget('peace', thresholdFactor);
  return Math.max(
    acceptanceDeficit,
    round2(target - recipientStanding),
    round2(target - proposerStanding),
    0
  );
}

/** Product of bonus factors for all specials on a planet. */
export function getPlanetSpecialMultiplier(special?: string | null): number {
  if (!special) return 1;
  let multiplier = 1;
  for (const raw of special.split(',')) {
    const name = raw.trim();
    const factor = PLANET_SPECIAL_MULTIPLIERS[name];
    if (factor !== undefined) multiplier *= factor;
  }
  return multiplier;
}

/** Net compensation budget for a counter-offer at a different treaty level. */
export function counterCompensationBudget(
  offeredTreaty: TreatyType,
  counterTreaty: TreatyType,
  originalOfferValue: number,
  thresholdFactor = 1
): number {
  const levelDelta = Math.abs(
    getTreatyGoodwillTarget(counterTreaty, thresholdFactor) -
      getTreatyGoodwillTarget(offeredTreaty, thresholdFactor)
  );
  return round2(originalOfferValue - levelDelta);
}

/** Acceptance probability for a counter-offer, analogous to treaty acceptance. */
export function counterOfferAcceptanceProbability(
  offeredTreaty: TreatyType,
  counterTreaty: TreatyType,
  originalOfferValue: number,
  requestedValue: number,
  offeredValue: number,
  thresholdFactor = 1
): number {
  const budget = counterCompensationBudget(
    offeredTreaty,
    counterTreaty,
    originalOfferValue,
    thresholdFactor
  );
  const margin = round2(budget - (requestedValue - offeredValue));
  const z = TREATY_SIGMOID_STEEPNESS * margin;
  const prob = 1 / (1 + Math.exp(-z));
  return Math.max(DIPLOMACY_PROBABILITY_MIN, Math.min(DIPLOMACY_PROBABILITY_MAX, prob));
}

/** Roll whether the AI accepts a counter-offer. */
export function counterOfferAccepted(
  offeredTreaty: TreatyType,
  counterTreaty: TreatyType,
  originalOfferValue: number,
  requestedValue: number,
  offeredValue: number,
  thresholdFactor = 1
): boolean {
  const prob = counterOfferAcceptanceProbability(
    offeredTreaty,
    counterTreaty,
    originalOfferValue,
    requestedValue,
    offeredValue,
    thresholdFactor
  );
  return Math.random() < prob;
}

/**
 * Standing value of a planet asset: the standing equivalent of a colony-ship
 * credit donation plus population value including unused capacity, multiplied by planet specials.
 */
export function planetCompensationValue(
  population: number,
  maxPopulation: number,
  recipientIncome: number,
  special: string | null = 'none'
): number {
  const base =
    standingDeltaFromCredits(colonyShipCreditValue(), recipientIncome) +
    DIPLOMACY_PLANET_POP_VALUE *
      (population + DIPLOMACY_PLANET_UNUSED_POP_FACTOR * Math.max(0, maxPopulation - population));
  return round2(base * getPlanetSpecialMultiplier(special));
}

/**
 * Minimum integer credit amount needed to gain at least `desiredDelta` standing
 * for the recipient. Returns null when the delta cannot be achieved by a single
 * credit gift (above the +10 cap) or the recipient has no income.
 */
export function creditsForStandingDelta(
  desiredDelta: number,
  recipientIncomePerTurn: number
): number | null {
  if (desiredDelta <= 0) return 0;
  if (desiredDelta > DIPLOMACY_CREDIT_STANDING_CAP || recipientIncomePerTurn <= 0) return null;
  let amount = Math.max(
    1,
    Math.ceil((desiredDelta * recipientIncomePerTurn) / DIPLOMACY_CREDIT_STANDING_SLOPE)
  );
  while (standingDeltaFromCredits(amount, recipientIncomePerTurn) < desiredDelta) {
    amount++;
  }
  return amount;
}

/**
 * Standing delta for one turn of a post-acceptance goodwill ramp.
 * Spreads the stored remaining amount evenly across the remaining turns so the
 * ramp is independent of standing changes from other events.
 */
export function goodwillStandingDelta(remainingDelta: number, turnsRemaining: number): number {
  if (turnsRemaining <= 0 || remainingDelta <= 0) return 0;
  if (turnsRemaining === 1) return round2(remainingDelta);
  return round2(remainingDelta / turnsRemaining);
}

/**
 * Check if a treaty can be offered given the current treaty state.
 * - War: always offerable (manual declaration)
 * - Ceasefire: only when currently at war
 * - Peace: only when currently at war or ceasefire
 * - Trade / joint research: offerable except during war
 * - Non-aggression, Mutual Defense, Alliance: freely offerable
 */
export function canOfferTreaty(
  currentTreaty: TreatyType | undefined,
  requestedTreaty: TreatyType
): boolean {
  if (requestedTreaty === 'war') return true;
  if (requestedTreaty === 'trade' || requestedTreaty === 'joint_research') {
    return currentTreaty !== 'war';
  }
  if (requestedTreaty === 'ceasefire') return currentTreaty === 'war';
  if (requestedTreaty === 'peace') return currentTreaty === 'war' || currentTreaty === 'ceasefire';
  return true; // trade, non_aggression, mutual_defense, alliance are freely offerable
}

/**
 * Check if a treaty can be broken.
 * War cannot be broken — only replaced by ceasefire or peace.
 */
export function canBreakTreaty(treatyType: TreatyType): boolean {
  return treatyType !== 'war';
}

/**
 * Determine if space combat should occur between two players given their treaty.
 * - No treaty: combat allowed (default state)
 * - War: combat allowed
 * - Ceasefire / Peace: combat allowed (not formal war, but ships still engage)
 * - Non-aggression+: combat NOT allowed (ships coexist peacefully)
 */
export function treatyAllowsCombat(treatyType: TreatyType | undefined): boolean {
  if (treatyType === undefined) return true;
  if (treatyType === 'war') return true;
  if (treatyType === 'trade' || treatyType === 'joint_research') return true;
  // ceasefire, peace, non_aggression, mutual_defense, alliance — no auto-combat
  return false;
}

/**
 * Check if the treaty type provides shared ship visibility.
 * Mutual defense and alliance share ship positions.
 */
export function treatyIsNonAggressionOrBetter(treatyType: TreatyType | undefined): boolean {
  return (
    treatyType === 'non_aggression' || treatyType === 'mutual_defense' || treatyType === 'alliance'
  );
}

export function treatySharesShips(treatyType: TreatyType | undefined): boolean {
  return treatyType === 'mutual_defense' || treatyType === 'alliance';
}

/**
 * Check if the treaty type provides full shared visibility (stars + planets + ships).
 * Only alliance provides this.
 */
export function treatySharesAllVisibility(treatyType: TreatyType | undefined): boolean {
  return treatyType === 'alliance';
}
