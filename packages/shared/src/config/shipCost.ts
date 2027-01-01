/**
 * Pure ship production-cost primitives shared by runtime code and codegen.
 *
 * This module intentionally has no dependency on generated constants or loaded
 * database configs, so `scripts/generate-constants.ts` can reuse it while
 * deriving generated config values.
 */

export const FTL_DRIVE_COMPONENT = 'ftl_drive';

/** Production cost of an FTL drive at a hull rank (0 = tiny). */
export function computeFtlDriveCost(ftlBaseCost: number, hullRank: number): number {
  if (hullRank <= 0) return ftlBaseCost;
  return ftlBaseCost * hullRank * hullRank;
}

export interface DesignProductionCostInput {
  hullBaseCost: number;
  hullRank: number;
  components: readonly string[];
  componentCost: (componentName: string) => number;
}

/** Compute total design production cost (hull + components, FTL rank-scaled). */
export function computeDesignProductionCost(input: DesignProductionCostInput): number {
  let total = input.hullBaseCost;
  const ftlBaseCost = input.componentCost(FTL_DRIVE_COMPONENT);
  for (const component of input.components) {
    total +=
      component === FTL_DRIVE_COMPONENT
        ? computeFtlDriveCost(ftlBaseCost, input.hullRank)
        : input.componentCost(component);
  }
  return total;
}
