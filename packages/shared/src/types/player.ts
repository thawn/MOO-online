export interface Player {
  id: number;
  name: string;
  color: string;
  species: string;
  homeworld_name: string;
  optimal_env: string;
  gdp: number;
  research: number;
  industry_per_capita: number;
  pop_growth: number;
  waste: number;
  additional_pop_cost: number;
  industry_cost: number;
  waste_cost: number;
  defense_cost: number;
}

/** Public info exposed to opponents */
export interface PlayerPublic {
  id: number;
  name: string;
  color: string;
  species: string;
}
