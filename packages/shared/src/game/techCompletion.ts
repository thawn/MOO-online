/**
 * Tech completion logic extracted from server route handlers.
 * Pure functions — no DB access, no side effects.
 *
 * The server route handler calls these functions and is responsible for
 * persisting the results to the database.
 */

import type { Tech, TechCategory } from '../types/tech.js';
import type { PlayerResearchAllocation, PlayerResearchProgress } from '../types/tech.js';
import type { PlayersRow } from '../types/generated.js';

/**
 * Compute the probabilistic tech completion chance.
 * P(completed) = 1 - exp(-progress / cost)
 */
export function computeCompletionChance(progress: number, cost: number): number {
  return 1 - Math.exp(-progress / cost);
}

/**
 * Simulate the tech completion RNG check.
 * Returns true if the tech is considered completed.
 * Accepts an optional RNG function for testability.
 */
export function simulateTechCompletion(chance: number, rng = Math.random): boolean {
  return rng() < chance;
}

/**
 * Compute the column updates for a tech effect on a player.
 * Returns partial row updates for `set` and `append` operations.
 * Returns null for `multiply` and `unmask` (computed on-the-fly).
 */
export function computeTechEffect(tech: Tech): Partial<PlayersRow> | null {
  switch (tech.operation) {
    case 'set': {
      const result: Record<string, unknown> = {};
      result[tech.target_column!] = tech.target_value;
      return result;
    }
    case 'append': {
      // append needs the existing JSON array value from the player row.
      // We can't compute the full result as a pure function here,
      // so we return metadata that the caller uses.
      return null;
    }
    default:
      return null;
  }
}

/**
 * Accumulate research progress for a category.
 * progress += effectiveResearch * (allocation[cat] / 100)
 */
export function accumulateTechProgress(
  currentProgress: number,
  effectiveResearch: number,
  allocationPct: number,
): number {
  return currentProgress + effectiveResearch * (allocationPct / 100);
}

/**
 * Full tech completion flow for a single category.
 * Returns the outcome and any column updates to apply.
 */
interface TechCompletionResult {
  completed: boolean;
  progress: number;
  completedTechName: string | null;
  /** Column values to SET (for 'set' operations) */
  setUpdates: Partial<PlayersRow> | null;
  /** Value to APPEND to player JSON column (for 'append' operations) */
  appendUpdate: { column: string; value: string } | null;
}

export function processTechCompletion(
  tech: Tech,
  currentProgress: number,
  effectiveResearch: number,
  allocationPct: number,
  rng = Math.random,
): TechCompletionResult {
  const progress = accumulateTechProgress(currentProgress, effectiveResearch, allocationPct);

  if (progress >= tech.cost) {
    const chance = computeCompletionChance(progress, tech.cost);
    if (simulateTechCompletion(chance, rng)) {
      // Completed
      let setUpdates: Partial<PlayersRow> | null = null;
      let appendUpdate: { column: string; value: string } | null = null;

      if (tech.operation === 'set' && tech.target_column && tech.target_value) {
        const result: Record<string, unknown> = {};
        result[tech.target_column] = tech.target_value;
        setUpdates = result as Partial<PlayersRow>;
      } else if (tech.operation === 'append' && tech.target_column && tech.target_value) {
        appendUpdate = { column: tech.target_column, value: tech.target_value };
      }

      return {
        completed: true,
        progress: 0,
        completedTechName: tech.name,
        setUpdates,
        appendUpdate,
      };
    }
  }

  return {
    completed: false,
    progress,
    completedTechName: null,
    setUpdates: null,
    appendUpdate: null,
  };
}
