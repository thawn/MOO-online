export interface Planet {
  id: number;
  star_id: number;
  name: string;
  environment: string;
  size: string;
  /** Comma-separated list e.g. "rich,fertile" or "none" */
  special: string;
  max_pop: number;
  owner_id: number | null;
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
