import type { PlanetsRow } from './generated.js';

/**
 * Planet as used in game logic — columns that always carry defaults are
 * narrowed from `T | null` to `T`.  The raw DB row type is `PlanetsRow`.
 */
export interface Planet extends Omit<
  PlanetsRow,
  | 'name'
  | 'environment'
  | 'size'
  | 'special'
  | 'industry'
  | 'population'
  | 'defense'
  | 'troops'
  | 'pollution'
  | 'focus'
  | 'governor'
  | 'governor_defense_target'
  | 'lockedSliders'
  | 'shipResources'
  | 'defenseResources'
  | 'industryResources'
  | 'ecoResources'
  | 'researchResources'
  | 'terraform_progress'
  | 'terraform_count'
> {
  name: string | null;
  environment: string;
  size: string;
  /** Comma-separated list e.g. "rich,fertile" or "none" */
  special: string;
  industry: number;
  population: number;
  defense: number;
  /** Ground troops stationed on this planet */
  troops: number;
  pollution: number;
  focus: string;
  /** Governor assignment: inherit, none, ship, research, terraform, or defense. */
  governor?: string;
  /** Number of planetary defenses to build when the governor is defense. */
  governor_defense_target?: number;
  /** Comma-separated locked slider keys, e.g. "shipResources,ecoResources" or "" */
  lockedSliders: string;
  shipResources: number;
  defenseResources: number;
  industryResources: number;
  ecoResources: number;
  researchResources: number;
  /** Accumulated ECO surplus toward next environment advance. */
  terraform_progress: number;
  /** Number of times this planet has been terraformed. */
  terraform_count: number;
}

export interface PlanetStats {
  useable_industry: number;
  max_industry: number;
  current_gdp: number;
  clean_eco_cost: number;
  bonus: {
    gdp: number;
    research: number;
    pop_growth: number;
  };
}

/** Planet as returned to the client — stats computed and inlined, never stored */
export interface PlanetWithStats extends Planet {
  stats: PlanetStats;
}
