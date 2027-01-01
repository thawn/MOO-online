import type { Tech, TechCategory, PlayerMaxTechLevels, CategoryLevelTechs } from '../types/tech.js';
import { createTechCategoryNumberMap, createTechCategoryRecord } from '../types/tech.js';
import { TECH_CATEGORIES } from '../config/generatedConstants.js';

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
  maxLevels: PlayerMaxTechLevels
): Set<number> {
  const visible = new Set<number>();

  for (const tech of allTechs) {
    const maxLevel = maxLevels[tech.category] ?? 0;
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
  level: number
): number {
  const techsAtLevel = allTechs.filter((t) => t.category === category && t.level === level);
  if (techsAtLevel.length === 0) return 0;
  return Math.min(...techsAtLevel.map((t) => t.cost));
}

/**
 * Get the max level available for a category.
 */
export function getMaxLevelForCategory(allTechs: Tech[], category: TechCategory): number {
  const levels = allTechs.filter((t) => t.category === category).map((t) => t.level);
  return levels.length > 0 ? Math.max(...levels) : 0;
}

/** Compute max researched level per category from acquired tech IDs. */
export function computeMaxTechLevels(
  allTechs: Tech[],
  researchedTechIds: readonly number[]
): PlayerMaxTechLevels {
  const maxLevels = createTechCategoryNumberMap();
  const researched = new Set(researchedTechIds);
  for (const tech of allTechs) {
    if (!researched.has(tech.id)) continue;
    maxLevels[tech.category] = Math.max(maxLevels[tech.category] ?? 0, tech.level);
  }
  return maxLevels;
}

export interface ResearchProjection {
  maxLevels: PlayerMaxTechLevels;
  visibleTechs: Tech[];
  categoryTechs: Record<TechCategory, CategoryLevelTechs[]>;
  researchedTechNames: string[];
}

/** Build the shared visible-tech, category, and max-level projection. */
export function buildResearchProjection(
  allTechs: Tech[],
  researchedTechIds: readonly number[]
): ResearchProjection {
  const maxLevels = computeMaxTechLevels(allTechs, researchedTechIds);
  const visibleTechIds = computeVisibleTechIds(allTechs, maxLevels);
  const visibleTechs = allTechs.filter((tech) => visibleTechIds.has(tech.id));
  const categoryTechs = createTechCategoryRecord<CategoryLevelTechs[]>(() => []);
  for (const category of TECH_CATEGORIES) {
    const catTechs = visibleTechs.filter((tech) => tech.category === category);
    const levels = Array.from(new Set(catTechs.map((tech) => tech.level))).sort((a, b) => a - b);
    categoryTechs[category] = levels.map((level) => ({
      level,
      cost: getCategoryLevelCost(allTechs, category, level),
      techs: catTechs.filter((tech) => tech.level === level),
    }));
  }
  const researched = new Set(researchedTechIds);
  const researchedTechNames = allTechs
    .filter((tech) => researched.has(tech.id))
    .map((tech) => tech.name);
  return { maxLevels, visibleTechs, categoryTechs, researchedTechNames };
}

/**
 * Compute player stat bonuses from researched techs.
 * Returns a map of column -> multiplicative factor (product of all applicable techs).
 * Only includes columns where factor != 1.0.
 */
export function computeTechBonuses(researchedTechs: Tech[]): Record<string, number> {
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
