import type { PlayersRow } from './generated.js';

/**
 * Player as used in game logic. `species` and `homeworld_name` are narrowed
 * to non-null since they are always populated at runtime.
 */
export interface Player extends Omit<PlayersRow, 'species' | 'homeworld_name'> {
  species: string;
  homeworld_name: string;
}

/** Public info exposed to opponents */
export interface PlayerPublic {
  id: number;
  name: string;
  color: string;
  species: string;
}
