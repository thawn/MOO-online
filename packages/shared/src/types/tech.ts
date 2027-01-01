import type { TechRow } from '../types/generated.js';
import { TECH_CATEGORIES } from '../config/generatedConstants.js';

export type TechCategory = (typeof TECH_CATEGORIES)[number];
export type TechOperation = 'multiply' | 'set' | 'append' | 'unmask';

export interface Tech extends Omit<TechRow, 'category' | 'operation' | 'target_value'> {
  category: TechCategory;
  operation: TechOperation;
  target_value: string | null;
}

/** Build a complete record keyed by the generated research categories. */
export function createTechCategoryRecord<T>(factory: () => T): Record<TechCategory, T> {
  return Object.fromEntries(TECH_CATEGORIES.map((category) => [category, factory()])) as Record<
    TechCategory,
    T
  >;
}

/** Build a complete numeric map with every generated research category. */
export function createTechCategoryNumberMap(value = 0): Record<TechCategory, number> {
  return createTechCategoryRecord(() => value);
}

/** Per-category numeric values keyed by research category. */
export type TechCategoryNumberMap = Record<TechCategory, number>;

export type PlayerResearchAllocation = TechCategoryNumberMap & {
  /** Focus category - absorbs remainder when other sliders change. */
  focus: TechCategory;
  /** Comma-separated locked category names (same format as planet lockedSliders). */
  lockedCategories: string;
};

export type PlayerResearchProgress = TechCategoryNumberMap;

/** Per-category current research target level (0 = nothing being researched). */
export type PlayerCurrentTechLevels = TechCategoryNumberMap;

/** Per-category max researched level for a player. */
export type PlayerMaxTechLevels = TechCategoryNumberMap;

/** Techs available at a given category level. */
export interface CategoryLevelTechs {
  level: number;
  cost: number;
  techs: Tech[];
}

export interface ResearchState {
  points: number;
  allocation: PlayerResearchAllocation;
  progress: PlayerResearchProgress;
  /** Target level being researched per category (0 = none). */
  currentLevels: PlayerCurrentTechLevels;
  /** Max level already researched per category. */
  maxLevels: PlayerMaxTechLevels;
  researchedTechIds: number[];
  /** Names of researched techs, used for ship component unlock checks. */
  researchedTechNames: string[];
  /** All techs visible to the player (given their current levels). */
  visibleTechs: Tech[];
  /** Techs grouped by category for tree display. */
  categoryTechs: Record<TechCategory, CategoryLevelTechs[]>;
}

/**
 * Maps each research category to its DB column names in
 * player_research_allocation. Structurally derived from the table schema.
 */
export const CATEGORY_CONFIG = {
  industry: {
    pctKey: 'industry_pct' as const,
    currentKey: 'current_industry_tech_level' as const,
    progressKey: 'industry_progress' as const,
  },
  research: {
    pctKey: 'research_pct' as const,
    currentKey: 'current_research_tech_level' as const,
    progressKey: 'research_progress' as const,
  },
  defense: {
    pctKey: 'defense_pct' as const,
    currentKey: 'current_defense_tech_level' as const,
    progressKey: 'defense_progress' as const,
  },
  planetology: {
    pctKey: 'planetology_pct' as const,
    currentKey: 'current_planetology_tech_level' as const,
    progressKey: 'planetology_progress' as const,
  },
  propulsion: {
    pctKey: 'propulsion_pct' as const,
    currentKey: 'current_propulsion_tech_level' as const,
    progressKey: 'propulsion_progress' as const,
  },
  sociology: {
    pctKey: 'sociology_pct' as const,
    currentKey: 'current_sociology_tech_level' as const,
    progressKey: 'sociology_progress' as const,
  },
} as const;
