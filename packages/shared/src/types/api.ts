import type { PlanetWithStats } from './planet.js';
import type { Star, StarTypeBonus } from './star.js';
import type { Player, PlayerPublic } from './player.js';
import type { PlanetSpecialBonus } from '../game/planetStats.js';

// ---- Request types ----

export interface NewGalaxyRequest {
  num_stars?: number;
  num_players?: number;
  currentPlayer: number;
  species_names?: string[];
  /** Galaxy age: 'young', 'average', or 'old'. Affects star type distribution. Default: 'average'. */
  galaxy_age?: string;
  /** Average number of planets per star system (Poisson mean). Default: 5. */
  avg_planets_per_star?: number;
}

export interface GetPlayerGameDataRequest {
  currentPlayer: number;
}

export interface StoreUserInputRequest {
  currentPlayer: number;
  planets?: Record<string, Record<string, string | number>>;
  stars?: Record<string, Record<string, string | number>>;
}

export interface NextTurnRequest {
  currentPlayer: number;
}

// ---- Response types ----

export interface GameStateResponse {
  message: string;
  stars: Star[];
  planets: {
    owned: Record<string, PlanetWithStats>;
    explored: Record<string, PlanetWithStats>;
  };
  players: {
    player: Record<string, Player>;
    opponents: Record<string, PlayerPublic>;
  };
  config: {
    species: string[];
    planetSpecials: PlanetSpecialBonus[];
    starTypes: Record<string, StarTypeBonus>;
  };
}

export interface StoreUserInputResponse {
  message: string;
  data?: number;
  details?: Record<string, number>;
}
