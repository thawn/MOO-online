/**
 * Pure functions for the diplomacy standing system.
 * Standing score range: [-100, 100].
 * Derived state:
 *   standing >= 0    → 'peace'
 *   standing < 0, >= -30  → 'alert'
 *   standing < -30  → 'war'
 */

/** Clamp a standing value to [-100, 100]. */
export function clampStanding(value: number): number {
  return Math.max(-100, Math.min(100, value));
}

/** Derive the diplomatic state label from a numeric standing score. */
export function stateFromStanding(standing: number): 'peace' | 'alert' | 'war' {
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
  return Math.min(10, Math.round((amount / opponentIncomePerTurn) * 2));
}

/** Standing delta from sharing a tech. Based on tech cost, capped between 2 and 10. */
export function standingDeltaFromTech(techCost: number): number {
  return Math.min(10, Math.max(2, Math.round(techCost / 20)));
}

/** Standing penalty per battle — scales with total PP damage dealt. */
export function combatStandingPenalty(attackerPp: number, defenderPp: number): number {
  const totalDestruction = attackerPp + defenderPp;
  return Math.max(5, Math.min(25, Math.round(totalDestruction / 20)));
}

/** Bonus for attacking a common enemy: +3 per battle. */
export function jointAttackBonus(): number {
  return 3;
}

/** Passive decay toward 0 — 1% per turn. */
export function passiveDecay(standing: number): number {
  return Math.round(standing * 0.99);
}

/**
 * When combat occurs, force standing to at least -30 (war threshold).
 * Also applies the combat-specific penalty on top.
 */
export function applyCombatStanding(standing: number, penalty: number): number {
  const combatValue = standing - penalty;
  return clampStanding(Math.max(combatValue, -100));
}
