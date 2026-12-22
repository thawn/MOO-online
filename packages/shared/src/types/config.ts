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

export const AI_DIFFICULTIES = ['easy', 'medium', 'hard', 'impossible'] as const;
export type AiDifficulty = (typeof AI_DIFFICULTIES)[number];

/** Player slot control options: human-controlled or an AI difficulty preset. */
export const PLAYER_CONTROL_OPTIONS = ['human', ...AI_DIFFICULTIES] as const;
export type PlayerControlOption = (typeof PLAYER_CONTROL_OPTIONS)[number];

/** Type guard for AI difficulty names. */
export function isAiDifficulty(value: string): value is AiDifficulty {
  return (AI_DIFFICULTIES as readonly string[]).includes(value);
}

/** Type guard for player control options (human or AI difficulty). */
export function isPlayerControlOption(value: string): value is PlayerControlOption {
  return (PLAYER_CONTROL_OPTIONS as readonly string[]).includes(value);
}
