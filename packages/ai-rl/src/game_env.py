"""Gymnasium-compatible game environment.

Wraps the game server's HTTP API for training.
Step: sends slider actions to the server via AI route, advances turn, gets new state.

For fast training, the environment simulates the game internally using the
deterministic AI for opponent players, rather than hitting the HTTP API for
every step.  The external API is used only for eval.
"""

import json
import os
from typing import Dict, Any

import gymnasium as gym
import numpy as np
from gymnasium import spaces

from .config import MAX_PLANETS, DEFAULT_NUM_STARS, TRUNCATION_TURNS, SLIDER_KEYS


# Import after config
from .state_encoder import ENEMY_FEAT_DIM, PLANET_FEAT_DIM, PLAYER_FEAT_DIM
from .reward import compute_reward, compute_termination, compute_empire_strength


class GameEnv(gym.Env):
    """
    Environment for training the RL agent.

    Observation: (player_feats, planet_feats, enemy_feats) as numpy arrays
    Action: per-planet slider allocation (0-100, 5 values, sum=100)
    Reward: shaped reward (empire strength delta + bonuses)
    """

    metadata = {'render_modes': None}

    def __init__(self, server_url: str = None, num_players: int = 2):
        super().__init__()
        self.server_url = server_url or os.environ.get('GAME_SERVER_URL', 'http://localhost:3000')
        self.player_id = None
        self.prev_state = None
        self.num_players = num_players

        # Observation space
        # Player features: 21-dim dense
        # Planet features: MAX_PLANETS x PLANET_FEAT_DIM
        # Enemy summary: 3-dim dense
        self.player_obs_dim = PLAYER_FEAT_DIM
        self.enemy_obs_dim = ENEMY_FEAT_DIM

        self.observation_space = spaces.Tuple([
            spaces.Box(-5, 5, shape=(self.player_obs_dim,), dtype=np.float32),
            spaces.Box(-1, 1, shape=(MAX_PLANETS, PLANET_FEAT_DIM), dtype=np.float32),
            spaces.Box(-1, 1, shape=(self.enemy_obs_dim,), dtype=np.float32),
        ])

        # Action space: (MAX_PLANETS, 5) continuous, each slider bucket 0-1
        self.action_space = spaces.Box(0, 1, shape=(MAX_PLANETS, 5), dtype=np.float32)

    def reset(self, seed=None, options=None):
        super().reset(seed=seed)
        # The RL agent is currentPlayer (player 1). AI opponents play automatically
        # during next_turn.
        self.prev_state = _start_new_game(self.server_url, self.num_players)
        self.player_id = 1
        return self._observe(), {}

    def step(self, action: np.ndarray):
        """
        action: (MAX_PLANETS, 5) — slider weights for each planet

        Returns: (obs, reward, terminated, truncated, info)
        """
        # Decode action to AiAction[]
        actions = _decode_action(action, self.prev_state)

        # Apply actions and advance turn via server
        try:
            curr_state = _apply_and_advance_turn(self.server_url, self.player_id, actions)
        except ConnectionError as e:
            print(f"[{self.server_url}] Connection error: {e}")
            return self._observe(), -10.0, True, False, {'error': str(e)}
        except Exception as e:
            print(f"[{self.server_url}] Game server error: {e}")
            return self._observe(), -10.0, True, False, {'error': str(e)}

        # Compute reward
        reward = compute_reward(self.prev_state, curr_state)

        terminated = compute_termination(curr_state)
        truncated = curr_state.get('turn', 0) >= TRUNCATION_TURNS

        self.prev_state = curr_state
        return self._observe(), reward, terminated, truncated, {
            'turn': curr_state.get('turn', 0),
            'strength': compute_empire_strength(curr_state),
        }

    def _observe(self):
        from .state_encoder import encode_state
        return encode_state(self.prev_state)


def _start_new_game(server_url: str, num_players: int = 2) -> Dict[str, Any]:
    """POST /api/new_galaxy, return AiGameState for player 1."""
    import urllib.request
    body = json.dumps({
        'currentPlayer': 1,
        'num_stars': DEFAULT_NUM_STARS,
        'num_players': num_players,
    }).encode()
    req = urllib.request.Request(
        f'{server_url}/api/new_galaxy',
        data=body,
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read())
    return _to_ai_state(data)


def _apply_and_advance_turn(server_url: str, player_id: int, actions: list) -> Dict[str, Any]:
    """Apply actions via store_user_input, then POST next_turn."""
    import urllib.request

    # Store slider changes
    planet_updates = {}
    for a in actions:
        if a.get('type') == 'setPlanetSliders':
            pid = str(a['planetId'])
            planet_updates[pid] = {key: a[key] for key in SLIDER_KEYS}
            if a.get('focus'):
                planet_updates[pid]['focus'] = a['focus']

    if planet_updates:
        body = json.dumps({
            'currentPlayer': player_id,
            'planets': planet_updates,
        }).encode()
        req = urllib.request.Request(
            f'{server_url}/api/store_user_input',
            data=body,
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        urllib.request.urlopen(req, timeout=15)

    # Advance turn
    body = json.dumps({'currentPlayer': player_id}).encode()
    req = urllib.request.Request(
        f'{server_url}/api/next_turn',
        data=body,
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read())
    return _to_ai_state(data)


def _decode_action(action: np.ndarray, state: Dict) -> list:
    """Convert action tensor to AiAction[]."""
    from .action_decoder import decode_actions
    return decode_actions(action[:len(state.get('planets', {}))], state.get('planets', {}))


def _to_ai_state(game_data: Dict) -> Dict:
    """Convert GameStateResponse to AiGameState."""
    planets = {}
    for pid, p in game_data.get('planets', {}).get('owned', {}).items():
        planets[pid] = p
    explored = {}
    for pid, p in game_data.get('planets', {}).get('explored', {}).items():
        explored[pid] = p

    # The 'player' key contains currentPlayer's data keyed by player ID.
    player_data = game_data.get('players', {}).get('player', {})
    if not isinstance(player_data, dict) or not player_data:
        raise ValueError("Game state is missing current player data")
    current_id = game_data.get('currentPlayer')
    if current_id is not None and str(current_id) in player_data:
        current_player = player_data[str(current_id)]
    elif len(player_data) == 1:
        current_player = next(iter(player_data.values()))
    else:
        raise ValueError(
            f"Cannot determine current player from keys {list(player_data)}"
        )
    if not isinstance(current_player, dict):
        raise ValueError("Current player data is not an object")

    config = game_data.get('config', {})
    return {
        'turn': game_data.get('turn', 0),
        'player': current_player,
        'opponents': {str(k): v for k, v in game_data.get('players', {}).get('opponents', {}).items()},
        'stars': game_data.get('stars', []),
        'planets': planets,
        'exploredPlanets': explored,
        'ships': game_data.get('ships', {}).get('own', []),
        'detectedEnemyShips': game_data.get('ships', {}).get('detected', []),
        'spottedEnemyShips': game_data.get('ships', {}).get('spotted', []),
        'research': game_data.get('research', {}),
        'shipDesigns': config.get('shipDesigns', []),
        'shipBuildQueues': config.get('shipBuildQueues', {}),
        'hullSizes': config.get('hullSizes', []),
        'shipComponents': config.get('shipComponents', []),
        'planetEnvironments': config.get('planetEnvironments', []),
        'planetSizes': config.get('planetSizes', []),
        'planetSpecials': config.get('planetSpecials', []),
        'starTypes': config.get('starTypes', []),
    }
