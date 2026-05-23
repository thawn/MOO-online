import type { TechRow } from '../types/generated.js';

export type TechCategory = 'industry' | 'research' | 'defense' | 'planetology' | 'diplomacy';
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
  diplomacy: number;
}

export interface PlayerCurrentTechs {
  industry: Tech | null;
  research: Tech | null;
  defense: Tech | null;
  planetology: Tech | null;
  diplomacy: Tech | null;
}

export interface ResearchState {
  points: number;
  allocation: PlayerResearchAllocation;
  currentTechs: PlayerCurrentTechs;
  researchedTechIds: number[];
  visibleTechs: TechWithPrereqs[];
}

export const TECH_CATEGORIES: TechCategory[] = ['industry', 'research', 'defense', 'planetology', 'diplomacy'];

export const CATEGORY_CONFIG = {
  industry: { pctKey: 'industry_pct' as const, currentKey: 'current_industry_tech_id' as const },
  research: { pctKey: 'research_pct' as const, currentKey: 'current_research_tech_id' as const },
  defense: { pctKey: 'defense_pct' as const, currentKey: 'current_defense_tech_id' as const },
  planetology: { pctKey: 'planetology_pct' as const, currentKey: 'current_planetology_tech_id' as const },
  diplomacy: { pctKey: 'diplomacy_pct' as const, currentKey: 'current_diplomacy_tech_id' as const },
} as const;
