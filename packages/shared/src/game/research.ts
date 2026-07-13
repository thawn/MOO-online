import type { Tech, TechCategory, PlayerMaxTechLevels } from '../types/tech.js';
import type { Player } from '../types/player.js';

/**
 * Check if a category level is unlocked (the previous level has been researched).
 * Level 1 is always unlocked.
 */
export function isLevelUnlocked(category: TechCategory, level: number, maxLevel: number): boolean {
  if (level <= 1) return true;
  return level <= maxLevel;
}

/**
 * Check if a category level is available for research (next level after max).
 */
export function isLevelAvailable(category: TechCategory, level: number, maxLevel: number): boolean {
  return level === maxLevel + 1;
}

/**
 * Compute visible tech IDs given max researched levels per category.
 * Shows up to maxLevel + 2 for each category (current researched + 2 ahead).
 */
export function computeVisibleTechIds(
  allTechs: Tech[],
  maxLevels: PlayerMaxTechLevels,
): Set<number> {
  const visible = new Set<number>();

  for (const tech of allTechs) {
    const maxLevel = maxLevels[tech.category];
    // Show techs up to 2 levels ahead of what's been researched
    if (tech.level <= maxLevel + 2) {
      visible.add(tech.id);
    }
  }

  return visible;
}

/**
 * Get the cost threshold for completing all techs at a given category level.
 * All techs at a level still complete together when the threshold is met.
 * The cost is the minimum tech cost at that level (not sum).
 */
export function getCategoryLevelCost(
  allTechs: Tech[],
  category: TechCategory,
  level: number,
): number {
  const techsAtLevel = allTechs.filter((t) => t.category === category && t.level === level);
  if (techsAtLevel.length === 0) return 0;
  return Math.min(...techsAtLevel.map((t) => t.cost));
}

/**
 * Get the max level available for a category.
 */
export function getMaxLevelForCategory(
  allTechs: Tech[],
  category: TechCategory,
): number {
  const levels = allTechs.filter((t) => t.category === category).map((t) => t.level);
  return levels.length > 0 ? Math.max(...levels) : 0;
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