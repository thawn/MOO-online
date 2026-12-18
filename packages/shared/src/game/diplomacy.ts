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
import type { TreatyType, WarState } from '../types/api.js';
import type { Tech, TechCategory, PlayerMaxTechLevels } from '../types/tech.js';
import { getCategoryLevelCost, getMaxLevelForCategory } from './research.js';
import {
  TREATY_THRESHOLDS,
  TREATY_BREAKING_PENALTY,
  TREATY_FORMATION_BONUS,
  TREATY_SIGMOID_STEEPNESS,
} from '../config/generatedConstants.js';
import { TECH_CATEGORIES } from '../config/generatedConstants.js';

/** Round to 1 decimal place. */
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Clamp a standing value to [-100, 100]. */
export function clampStanding(value: number): number {
  return Math.max(-100, Math.min(100, value));
}

/** Derive the diplomatic state label from a numeric standing score. */
export function stateFromStanding(standing: number): WarState {
  if (standing >= 0) return 'peace';
  if (standing >= -30) return 'alert';
  return 'war';
}

/**
 * Standing delta from sending credits.
 * The gift is measured against the opponent's income per turn. One full income/turn = +2 standing.
 * Minimum 0 (negligible gifts or zero income have no effect), maximum 10.
 */
export function standingDeltaFromCredits(amount: number, opponentIncomePerTurn: number): number {
  if (!opponentIncomePerTurn) return 0;
  return Math.min(10, round1((amount / opponentIncomePerTurn) * 2));
}

/**
 * Standing delta from sharing/trading a tech.
 * `cost` is the "effective cost" — for sharing it's the tech cost,
 * for trading it's the offer tech cost minus the required offer based on standing.
 */
export function standingDeltaFromTech(techCost: number, meanOpponentResearchCost: number): number {
  if (meanOpponentResearchCost <= 0) {
    return Math.min(10, Math.max(2, round1(techCost / 20)));
  }
  return Math.min(10, Math.max(0, round1((2 * techCost) / meanOpponentResearchCost)));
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
    const nextLevel = opponentMaxLevels[cat] + 1;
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
  const requiredOfferTechRP = ((150 - standing) / 100) * askedTechCost;
  const effectiveCost = offeredTechCost - requiredOfferTechRP;
  return standingDeltaFromTech(effectiveCost, meanOpponentResearchCost);
}

/** Standing penalty based on a player's own losses in PP (production points). */
export function combatStandingPenalty(myPp: number): number {
  if (myPp === 0) return 0;
  return Math.max(5, Math.min(25, round1(myPp / 20)));
}

/** Bonus for attacking a common enemy: +3 per battle. */
export function jointAttackBonus(): number {
  return 3;
}

/**
 * Standing bonus for the defender when the attacker loses a clear-attack battle.
 * Scales with the attacker's PP loss using the same formula as combatStandingPenalty.
 */
export function attackerLossStandingBonus(attackerPpLost: number): number {
  return combatStandingPenalty(attackerPpLost);
}

/** Passive decay toward 0 — 1% per turn. */
export function passiveDecay(standing: number): number {
  return round1(standing * 0.99);
}

/**
 * When combat occurs, force standing to at least -30 (war threshold).
 * Also applies the combat-specific penalty on top.
 */
export function applyCombatStanding(standing: number, penalty: number): number {
  const combatValue = standing - penalty;
  return clampStanding(Math.max(combatValue, -100));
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
  const immediateDelta = round1(totalDelta * 0.3);
  const remaining70 = totalDelta - immediateDelta;
  const perTurnDelta = Math.floor((remaining70 / duration) * 10) / 10;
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
  return round1(remaining70 - perTurnDelta * duration);
}

/**
 * Compute the break penalty for a tribute.
 * Penalty = -2 * standing_applied_so_far (twice the cumulative gain, negative).
 */
export function computeTributeBreakPenalty(standingAppliedSoFar: number): number {
  if (standingAppliedSoFar === 0) return 0;
  return round1(-2 * standingAppliedSoFar);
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
    // The loser (not the winner) lost ships.
    if (battle.winnerOwnerId === null || battle.winnerOwnerId === playerId) {
      return 0;
    }
    const lostShips =
      (battle.surrenderedShips?.length ?? 0) + (battle.destroyedUnarmedShips?.length ?? 0);
    return lostShips * 100;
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

/** Treaty hierarchy from worst to best, excluding independent trade agreements. */
export const TREATY_HIERARCHY: readonly TreatyType[] = [
  'war',
  'ceasefire',
  'peace',
  'non_aggression',
  'mutual_defense',
  'alliance',
] as const;

/** All valid treaty type values in hierarchical order, including trade. */
export const TREATY_TYPES: readonly TreatyType[] = [
  ...TREATY_HIERARCHY.slice(0, 3),
  'trade',
  ...TREATY_HIERARCHY.slice(3),
];

/** Human-readable names for treaty types. */
export const TREATY_NAMES: Record<string, string> = {
  war: 'War',
  ceasefire: 'Ceasefire',
  peace: 'Peace',
  non_aggression: 'Non-Aggression Pact',
  mutual_defense: 'Mutual Defense Pact',
  alliance: 'Alliance',
  trade: 'Trade Agreement',
};

/** Cooldown turns between treaty proposals for the same player pair. */
export { TREATY_COOLDOWN_TURNS } from '../config/generatedConstants.js';

/** Treaty acceptance threshold per treaty type. */
export { TREATY_THRESHOLDS } from '../config/generatedConstants.js';

/** Treaty breaking penalty per treaty type. */
export { TREATY_BREAKING_PENALTY } from '../config/generatedConstants.js';

/**
 * Compute the probability that a treaty offer is accepted based on standing.
 * Uses a sigmoid curve: 1 / (1 + exp(-k * (standing - threshold))).
 * At the threshold the probability is 50%.
 */
export function treatyAcceptanceProbability(standing: number, treatyType: TreatyType): number {
  const threshold = TREATY_THRESHOLDS[treatyType];
  const z = TREATY_SIGMOID_STEEPNESS * (standing - threshold);
  const prob = 1 / (1 + Math.exp(-z));
  return Math.max(0.01, Math.min(0.99, prob));
}

/**
 * Check if a treaty would be accepted based on standing and a random roll.
 */
export function treatyOfferAccepted(standing: number, treatyType: TreatyType): boolean {
  const prob = treatyAcceptanceProbability(standing, treatyType);
  return Math.random() < prob;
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
export function getTreatyThreshold(treatyType: TreatyType): number {
  return TREATY_THRESHOLDS[treatyType];
}

/**
 * Check if a treaty can be offered given the current treaty state.
 * - War: always offerable (manual declaration)
 * - Ceasefire: only when currently at war
 * - Peace: only when currently at war or ceasefire
 * - Trade: offerable except during war
 * - Non-aggression, Mutual Defense, Alliance: freely offerable
 */
export function canOfferTreaty(
  currentTreaty: TreatyType | undefined,
  requestedTreaty: TreatyType
): boolean {
  if (requestedTreaty === 'war') return true;
  if (requestedTreaty === 'trade') return currentTreaty !== 'war';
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
  if (treatyType === 'ceasefire') return true;
  if (treatyType === 'peace') return true;
  if (treatyType === 'trade') return true;
  // non_aggression, mutual_defense, alliance — no auto-combat
  return false;
}

/**
 * Check if the treaty type provides shared ship visibility.
 * Mutual defense and alliance share ship positions.
 */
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
