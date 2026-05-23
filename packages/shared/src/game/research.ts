import type { Tech, TechCategory } from '../types/tech.js';
import type { Player } from '../types/player.js';

/**
 * Check if all prerequisites of a tech are met (all present in researchedTechIds).
 */
export function arePrerequisitesMet(techId: number, researchedTechIds: number[], prereqMap: Record<number, number[]>): boolean {
  const prereqs = prereqMap[techId];
  if (!prereqs || prereqs.length === 0) return true;
  return prereqs.every((p) => researchedTechIds.includes(p));
}

/**
 * Compute visibility depth via BFS from researched techs.
 * Returns set of tech IDs visible (researchable + 2 levels ahead).
 */
export function computeVisibleTechIds(
  allTechs: Tech[],
  prereqMap: Record<number, number[]>,
  researchedTechIds: number[],
): Set<number> {
  const visible = new Set<number>();

  const reverseMap: Record<number, number[]> = {};
  for (const tech of allTechs) {
    if (!reverseMap[tech.id]) reverseMap[tech.id] = [];
  }
  for (const tech of allTechs) {
    const prereqs = prereqMap[tech.id];
    if (prereqs) {
      for (const prereqId of prereqs) {
        if (!reverseMap[prereqId]) reverseMap[prereqId] = [];
        reverseMap[prereqId].push(tech.id);
      }
    }
  }

  // Start BFS from researched techs
  const queue: Array<{ id: number; depth: number }> = researchedTechIds.map((id) => ({ id, depth: 0 }));
  const visited = new Set<number>();

  while (queue.length > 0) {
    const { id, depth } = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);

    if (depth <= 2) {
      visible.add(id);
    }

    if (depth < 2) {
      const children = reverseMap[id] || [];
      for (const childId of children) {
        if (!visited.has(childId)) {
          queue.push({ id: childId, depth: depth + 1 });
        }
      }
    }
  }

  // Also include level-1 techs with no prerequisites (always visible)
  for (const tech of allTechs) {
    if (tech.level === 1 && !prereqMap[tech.id]) {
      visible.add(tech.id);
    }
  }

  return visible;
}

/**
 * Compute player stat bonuses from researched techs.
 * Returns a map of column -> multiplicative factor (product of all applicable techs).
 * Only includes columns where factor != 1.0.
 */
export function computeTechBonuses(
  researchedTechs: Tech[],
): Record<string, number> {
  const columnFactors: Record<string, number[]> = {};

  for (const tech of researchedTechs) {
    if (tech.operation === 'multiply') {
      if (!columnFactors[tech.target_column]) {
        columnFactors[tech.target_column] = [];
      }
      columnFactors[tech.target_column].push(parseFloat(tech.target_value!));
    }
  }

  const bonuses: Record<string, number> = {};
  for (const [col, factors] of Object.entries(columnFactors)) {
    const product = factors.reduce((a, b) => a * b, 1);
    if (product !== 1) {
      bonuses[col] = product;
    }
  }

  return bonuses;
}

/**
 * Apply tech bonuses to a player object, returning effective values.
 * Only modifies columns present in the bonus map.
 */
export function applyTechBonuses(player: Player, bonuses: Record<string, number>): Record<string, number> {
  const effective: Record<string, number> = {};
  for (const [col, bonus] of Object.entries(bonuses)) {
    const base = (player as unknown as Record<string, number>)[col];
    if (base !== undefined) {
      effective[col] = base * bonus;
    }
  }
  return effective;
}

/**
 * Get the allocation percentage key for a research category.
 */
export function getAllocationPctKey(category: TechCategory): string {
  return `${category}_pct` as string;
}

/**
 * Validate allocation percentages sum to 100.
 */
export function validateAllocation(allocation: Record<string, number>): boolean {
  const sum = Object.values(allocation).reduce((a, b) => a + b, 0);
  return Math.abs(sum - 100) < 0.01;
}
