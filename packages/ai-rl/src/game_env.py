"""Gymnasium-compatible game environment.

Wraps the game server's HTTP API for training.
Step: sends slider actions to the server via AI route, advances turn, gets new state.

For fast training, the environment simulates the game internally using the
deterministic AI for opponent players, rather than hitting the HTTP API for
every step. The external API is used only for eval.
"""

import json
import os
from typing import Dict, Any, List

import gymnasium as gym
import numpy as np
from gymnasium import spaces

from .config import MAX_PLANETS, DEFAULT_NUM_STARS, TRUNCATION_TURNS, SLIDER_DIM
from .observation import (
    ENEMY_FEAT_DIM,
    PLANET_FEAT_DIM,
    PLAYER_FEAT_DIM,
    ObservationState,
    to_observation_state,
)
from .reward import compute_reward, compute_termination, compute_empire_strength

DEFAULT_OPPONENT_DIFFICULTY = 'medium'


class GameEnv(gym.Env):
    """
    Environment for training the RL agent.

    Observation: (player_feats, planet_feats, enemy_feats) as numpy arrays
    Action: per-planet sampled slider-key index (0..SLIDER_DIM-1)
    Reward: weighted component growth minus pollution penalty
    """

    metadata = {'render_modes': None}

    def __init__(self, server_url: str = None, num_players: int = 2):
        super().__init__()
        self.server_url = server_url or os.environ.get('GAME_SERVER_URL', 'http://localhost:3100')
        self.player_id = None
        self.prev_state = None
        self.num_players = num_players

        self.player_obs_dim = PLAYER_FEAT_DIM
        self.enemy_obs_dim = ENEMY_FEAT_DIM

        self.observation_space = spaces.Tuple([
            spaces.Box(-5, 5, shape=(self.player_obs_dim,), dtype=np.float32),
            spaces.Box(-1, 1, shape=(MAX_PLANETS, PLANET_FEAT_DIM), dtype=np.float32),
            spaces.Box(-1, 1, shape=(self.enemy_obs_dim,), dtype=np.float32),
        ])

        self.action_space = spaces.MultiDiscrete([SLIDER_DIM] * MAX_PLANETS)

    def reset(self, seed=None, options=None):
        super().reset(seed=seed)
        self.prev_state = _start_new_game(self.server_url, self.num_players)
        self.player_id = 1
        return self._observe(), {}

    def step(self, action: np.ndarray):
        """
        action: (MAX_PLANETS,) sampled slider-key indices

        Returns: (obs, reward, terminated, truncated, info)
        """
        actions = _decode_action(action, self.prev_state)
        prev_turn = int(self.prev_state.get('turn', 0))

        try:
            curr_state = _apply_and_advance_turn(self.server_url, self.player_id, actions)
        except ConnectionError as e:
            print(f"[{self.server_url}] Connection error: {e}")
            return self._observe(), -10.0, True, False, {'error': str(e)}
        except Exception as e:
            print(f"[{self.server_url}] Game server error: {e}")
            return self._observe(), -10.0, True, False, {'error': str(e)}

        terminated = compute_termination(curr_state)
        curr_turn = int(curr_state.get('turn', 0))
        if not terminated and curr_turn <= prev_turn:
            error = f"Turn did not advance after actions (stayed at turn {curr_turn})"
            print(f"[{self.server_url}] {error}")
            return self._observe(), -10.0, True, False, {'error': error}

        reward = compute_reward(self.prev_state, curr_state)
        truncated = (not terminated) and curr_turn >= TRUNCATION_TURNS

        self.prev_state = curr_state
        return self._observe(), reward, terminated, truncated, {
            'turn': curr_turn,
            'strength': compute_empire_strength(curr_state),
            'winner': curr_state.get('winner'),
        }

    def _observe(self):
        from .state_encoder import encode_state
        return encode_state(self.prev_state)


def explicit_difficulties(num_players: int, player_id: int = 1) -> List[str]:
    """Explicit player controls: RL-controlled player is human, opponents are AI."""
    difficulties = [DEFAULT_OPPONENT_DIFFICULTY] * num_players
    if 1 <= player_id <= num_players:
        difficulties[player_id - 1] = 'human'
    return difficulties


def _post_json(url: str, payload: Dict[str, Any], timeout: float = 30) -> Dict[str, Any]:
    import urllib.request

    body = json.dumps(payload).encode()
    req = urllib.request.Request(
        url,
        data=body,
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read())


def _start_new_game(server_url: str, num_players: int = 2) -> ObservationState:
    """POST /api/new_galaxy, return the shared observation DTO for player 1."""
    data = _post_json(
        f'{server_url}/api/new_galaxy',
        {
            'currentPlayer': 1,
            'num_stars': DEFAULT_NUM_STARS,
            'num_players': num_players,
            'difficulties': explicit_difficulties(num_players, 1),
        },
    )
    return to_observation_state(data)


def _resolve_pending_offers(
    server_url: str, player_id: int, data: Dict[str, Any]
) -> Dict[str, Any]:
    """Explicitly resolve AI treaty offers so turn processing cannot stall."""
    guard = 0
    while data.get('pendingTreatyOffers'):
        guard += 1
        if guard > 50:
            raise RuntimeError("Too many pending treaty offers while advancing turn")
        offer = data['pendingTreatyOffers'][0]
        action = 'acknowledge' if offer.get('informational') else 'decline'
        data = _post_json(
            f'{server_url}/api/resolve_treaty_offer',
            {
                'currentPlayer': player_id,
                'offerId': offer['id'],
                'action': action,
            },
            timeout=30,
        )
    return data


def _apply_and_advance_turn(
    server_url: str, player_id: int, actions: list
) -> ObservationState:
    """Apply actions via store_user_input, then POST next_turn."""
    planet_updates = {}
    for a in actions:
        if a.get('type') == 'setPlanetSliders':
            pid = str(a['planetId'])
            planet_updates[pid] = {key: a[key] for key in (
                'shipResources',
                'defenseResources',
                'industryResources',
                'ecoResources',
                'researchResources',
            )}
            if a.get('focus'):
                planet_updates[pid]['focus'] = a['focus']

    if planet_updates:
        _post_json(
            f'{server_url}/api/store_user_input',
            {'currentPlayer': player_id, 'planets': planet_updates},
            timeout=15,
        )

    data = _post_json(f'{server_url}/api/next_turn', {'currentPlayer': player_id}, timeout=30)
    data = _resolve_pending_offers(server_url, player_id, data)
    return to_observation_state(data)


def _decode_action(action: np.ndarray, state: Dict) -> list:
    """Convert a per-planet index tensor to SetPlanetSliders AI actions."""
    from .action_decoder import decode_action_indices
    planets = state.get('planets', {})
    return decode_action_indices(action[:len(planets)], planets)


def _to_ai_state(game_data: Dict) -> ObservationState:
    """Backwards-compatible alias for the shared observation DTO conversion."""
    return to_observation_state(game_data)
