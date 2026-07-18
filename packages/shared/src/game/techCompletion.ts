/**
 * Tech completion logic extracted from server route handlers.
 * Pure functions — no DB access, no side effects.
 *
 * The server route handler calls these functions and is responsible for
 * persisting the results to the database.
 *
 * With level-based research, the cost is the minimum tech cost at that level
 * (not sum). All techs at a level complete together when this threshold is met.
 */

import type { Tech } from '../types/tech.js';
import type { PlayersRow } from '../types/generated.js';

/**
 * Compute the probabilistic tech completion chance using a logistic sigmoid
 * centered at the tech cost. Sigma is `cost * sigmaFraction` — a player- or
 * species-specific factor (e.g. 0.1 means 10 % of cost).
 *
 * P = 1 / (1 + exp(-k * (progress - cost)))
 * k = 4 / σ
 *
 * At progress == cost, P = 50 %.
 * Smaller sigmaFraction → sharper curve → less variance in completion.
 */
export function computeCompletionChance(
  progress: number,
  cost: number,
  sigmaFraction: number
): number {
  const sigma = cost * sigmaFraction;
  const k = 4 / sigma;
  return 1 / (1 + Math.exp(-k * (progress - cost)));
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
 * Accumulate research progress for a category.
 * progress += effectiveResearch * (allocation[cat] / 100)
 */
export function accumulateTechProgress(
  currentProgress: number,
  effectiveResearch: number,
  allocationPct: number
): number {
  return currentProgress + effectiveResearch * (allocationPct / 100);
}

/**
 * Full tech completion flow for a single category level.
 * Returns the outcome and any column updates to apply.
 */
interface TechCompletionResult {
  completed: boolean;
  progress: number;
  completedTechNames: string[];
  /** The computed completion probability (0-1). Useful for detecting lucky early completions. */
  completionChance: number;
  /** Column values to SET (for 'set' operations) — merged across all techs at this level. */
  setUpdates: Partial<PlayersRow> | null;
  /** Values to APPEND to player JSON column (for 'append' operations) — one per tech. */
  appendUpdates: { column: string; value: string }[];
}

export function processCategoryLevelCompletion(
  /** All techs at this level for this category. */
  techs: Tech[],
  /** Level being researched. */
  level: number,
  /** Sum of all tech.cost values at this level. */
  levelCost: number,
  currentProgress: number,
  effectiveResearch: number,
  allocationPct: number,
  sigmaFraction: number,
  rng = Math.random
): TechCompletionResult {
  const progress = accumulateTechProgress(currentProgress, effectiveResearch, allocationPct);

  const chance = computeCompletionChance(progress, levelCost, sigmaFraction);
  if (simulateTechCompletion(chance, rng)) {
    const techNames = techs.map((t) => t.name);
    const setUpdates: Record<string, unknown> = {};
    const appendUpdates: { column: string; value: string }[] = [];

    for (const tech of techs) {
      if (tech.operation === 'set' && tech.target_column && tech.target_value) {
        setUpdates[tech.target_column] = tech.target_value;
      } else if (tech.operation === 'append' && tech.target_column && tech.target_value) {
        appendUpdates.push({ column: tech.target_column, value: tech.target_value });
      } else if (tech.operation === 'unmask') {
        // unmask is handled by the component filter (tech_name match), not the operation handler
      }
    }

    const finalSetUpdates =
      Object.keys(setUpdates).length > 0 ? (setUpdates as Partial<PlayersRow>) : null;
    return {
      completed: true,
      progress: 0,
      completedTechNames: techNames,
      completionChance: chance,
      setUpdates: finalSetUpdates,
      appendUpdates,
    };
  }

  return {
    completed: false,
    progress,
    completedTechNames: [],
    completionChance: 0,
    setUpdates: null,
    appendUpdates: [],
  };
}

/**
 * Backward-compatible wrapper for single-tech completion (used in legacy tests).
 */
export function processTechCompletion(
  tech: Tech,
  currentProgress: number,
  effectiveResearch: number,
  allocationPct: number,
  sigmaFraction: number,
  rng = Math.random
): TechCompletionResult {
  return processCategoryLevelCompletion(
    [tech],
    tech.level,
    tech.cost,
    currentProgress,
    effectiveResearch,
    allocationPct,
    sigmaFraction,
    rng
  );
}
