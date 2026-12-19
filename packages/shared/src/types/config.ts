export interface PlanetEnvironmentConfig {
  environment: string;
  population_factor: number;
}

export interface PlanetSizeConfig {
  size: string;
  population: number;
}

export interface PlanetSpecialConfig {
  special: string;
  bonus_factor: number;
  applied_to: string;
  prob_cutoff: number;
  description?: string;
}

export interface StarTypeConfig {
  type: string;
  prob: number;
  prob_old: number;
  prob_young: number;
  gdp_bonus: number;
  pop_growth_bonus: number;
  research_bonus: number;
  environment_bonus: number;
  size_bonus: number;
  description?: string;
}
