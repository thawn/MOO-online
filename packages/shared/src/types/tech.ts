import type { TechRow } from '../types/generated.js';
import { TECH_CATEGORIES as TECH_CATEGORIES_GEN } from '../config/generatedConstants.js';

export type TechCategory = 'industry' | 'research' | 'defense' | 'planetology' | 'propulsion';
export type TechOperation = 'multiply' | 'set' | 'append' | 'unmask';

export interface Tech extends Omit<TechRow, 'category' | 'operation' | 'target_value'> {
  category: TechCategory;
  operation: TechOperation;
  target_value: string | null;
}

export interface PlayerResearchAllocation {
  industry: number;
  research: number;
  defense: number;
  planetology: number;
  propulsion: number;
  /** Focus category - absorbs remainder when other sliders change. */
  focus: TechCategory;
  /** Comma-separated locked category names (same format as planet lockedSliders). */
  lockedCategories: string;
}

export interface PlayerResearchProgress {
  industry: number;
  research: number;
  defense: number;
  planetology: number;
  propulsion: number;
}

/** Per-category current research target level (0 = nothing being researched). */
export interface PlayerCurrentTechLevels {
  industry: number;
  research: number;
  defense: number;
  planetology: number;
  propulsion: number;
}

/** Per-category max researched level for a player. */
export interface PlayerMaxTechLevels {
  industry: number;
  research: number;
  defense: number;
  planetology: number;
  propulsion: number;
}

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

/** Research categories - runtime array derived from schema tech table */
export const TECH_CATEGORIES = TECH_CATEGORIES_GEN as TechCategory[];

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
} as const;
