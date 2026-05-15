import type { PlanetsRow } from './generated.js';

/**
 * Planet as used in game logic — columns that always carry defaults are
 * narrowed from `T | null` to `T`.  The raw DB row type is `PlanetsRow`.
 */
export interface Planet extends Omit<PlanetsRow, 'name' | 'environment' | 'size' | 'special' | 'industry' | 'population' | 'defense' | 'pollution' | 'focus' | 'lockedSliders' | 'shipResources' | 'defenseResources' | 'industryResources' | 'ecoResources' | 'researchResources'> {
  name: string | null;
  environment: string;
  size: string;
  /** Comma-separated list e.g. "rich,fertile" or "none" */
  special: string;
  industry: number;
  population: number;
  defense: number;
  pollution: number;
  focus: string;
  /** Comma-separated locked slider keys, e.g. "shipResources,ecoResources" or "" */
  lockedSliders: string;
  shipResources: number;
  defenseResources: number;
  industryResources: number;
  ecoResources: number;
  researchResources: number;
}

export interface PlanetStats {
  useable_industry: number;
  max_industry: number;
  current_gdp: number;
  clean_eco_cost: number;
  bonus: {
    industry: number;
    research: number;
    pop_growth: number;
  };
}

/** Planet as returned to the client — stats computed and inlined, never stored */
export interface PlanetWithStats extends Planet {
  stats: PlanetStats;
}
