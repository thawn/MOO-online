import type {
  GameStateResponse,
  StoreUserInputRequest,
  StoreUserInputResponse,
} from '@mooo/shared';

const BASE = '/api';

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${path} failed (${res.status}): ${text}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  newGalaxy(
    numStars: number,
    numPlayers: number,
    currentPlayer: number,
    speciesNames?: string[],
    galaxyAge?: string,
    avgPlanetsPerStar?: number,
  ): Promise<GameStateResponse> {
    return post('/new_galaxy', {
      num_stars: numStars,
      num_players: numPlayers,
      currentPlayer,
      species_names: speciesNames,
      galaxy_age: galaxyAge,
      avg_planets_per_star: avgPlanetsPerStar,
    });
  },

  getPlayerGameData(currentPlayer: number): Promise<GameStateResponse> {
    return post('/get_player_game_data', { currentPlayer });
  },

  storeUserInput(data: StoreUserInputRequest): Promise<StoreUserInputResponse> {
    return post('/store_user_input', data);
  },

  nextTurn(currentPlayer: number): Promise<GameStateResponse> {
    return post('/next_turn', { currentPlayer });
  },
};
