import type { TechRow } from '../types/generated.js';
import { TECH_CATEGORIES as TECH_CATEGORIES_GEN } from '../config/generatedConstants.js';

export type TechCategory = 'industry' | 'research' | 'defense' | 'planetology' | 'propulsion' | 'ground';
export type TechOperation = 'multiply' | 'set' | 'append' | 'unmask';

export interface Tech extends Omit<TechRow, 'category' | 'operation' | 'target_value'> {
  category: TechCategory;
  operation: TechOperation;
  target_value: string | null;
}

export interface TechWithPrereqs extends Tech {
  prerequisiteIds: number[];
}

export interface PlayerResearchAllocation {
  industry: number;
  research: number;
  defense: number;
  planetology: number;
  propulsion: number;
  ground: number;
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
  ground: number;
}

export interface PlayerCurrentTechs {
  industry: Tech | null;
  research: Tech | null;
  defense: Tech | null;
  planetology: Tech | null;
  propulsion: Tech | null;
  ground: Tech | null;
}

export interface ResearchState {
  points: number;
  allocation: PlayerResearchAllocation;
  progress: PlayerResearchProgress;
  currentTechs: PlayerCurrentTechs;
  researchedTechIds: number[];
  visibleTechs: TechWithPrereqs[];
}

/** Research categories - runtime array derived from schema tech table */
export const TECH_CATEGORIES = TECH_CATEGORIES_GEN as TechCategory[];

/**
 * Maps each research category to its DB column names in
 * player_research_allocation. Structurally derived from the table schema.
 */
export const CATEGORY_CONFIG = {
  industry: { pctKey: 'industry_pct' as const, currentKey: 'current_industry_tech_id' as const, progressKey: 'industry_progress' as const },
  research: { pctKey: 'research_pct' as const, currentKey: 'current_research_tech_id' as const, progressKey: 'research_progress' as const },
  defense: { pctKey: 'defense_pct' as const, currentKey: 'current_defense_tech_id' as const, progressKey: 'defense_progress' as const },
  planetology: { pctKey: 'planetology_pct' as const, currentKey: 'current_planetology_tech_id' as const, progressKey: 'planetology_progress' as const },
  propulsion: { pctKey: 'propulsion_pct' as const, currentKey: 'current_propulsion_tech_id' as const, progressKey: 'propulsion_progress' as const },
  ground: { pctKey: 'ground_pct' as const, currentKey: 'current_ground_tech_id' as const, progressKey: 'ground_progress' as const },
} as const;
