import type { PlayersRow } from './generated.js';
import type { PlayerControlOption } from './config.js';

/**
 * Player as used in game logic. `species`, `homeworld_name` are narrowed
 * to non-null since they are always populated at runtime. `colonizable_env`
 * is parsed from the DB JSON string into a string array.
 */
export interface Player extends Omit<
  PlayersRow,
  | 'species'
  | 'homeworld_name'
  | 'colonizable_env'
  | 'terraform_level'
  | 'ai_difficulty'
  | 'diplomacy_enabled'
  | 'empire_governor'
  | 'empire_governor_defense_target'
  | 'governors_enabled'
  | 'trade_revenue_factor'
  | 'joint_research_factor'
  | 'treaty_threshold_factor'
> {
  species: string;
  homeworld_name: string;
  colonizable_env: string[];
  /** Terraforming level: 0=none, 1=can terraform from minimal+, ..., 7=from radiated+. */
  terraform_level: number;
  /** Per-player control value: `'human'` or an AI difficulty preset. */
  ai_difficulty: PlayerControlOption;
  diplomacy_enabled?: number;
  empire_governor?: string;
  empire_governor_defense_target?: number;
  governors_enabled?: number;
  trade_revenue_factor?: number;
  joint_research_factor?: number;
  treaty_threshold_factor?: number;
}

/** Public info exposed to opponents */
export interface PlayerPublic {
  id: number;
  name: string;
  color: string;
  species: string;
  status?: Player['status'];
  troop_factor?: number;
  troop_attack?: number;
}
