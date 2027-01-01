"""Tests for reward/truncation semantics and evaluation bookkeeping."""

import io
import json
import os
import sys
from unittest.mock import patch

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from src.reward import compute_empire_components, compute_reward, compute_termination
from src.train import compute_gae
from src import eval as eval_mod


def _state(turn=0, planets=None, game_over=False, winner=None, techs=None):
    if planets is None:
        planets = {'1': {'population': 1, 'pollution': 0, 'max_pop': 10}}
    return {
        'turn': turn,
        'planets': planets,
        'research': {'researchedTechIds': techs or []},
        'gameOver': game_over,
        'winner': winner,
    }


def test_termination_uses_server_game_over():
    assert compute_termination(_state(turn=999)) is False
    assert compute_termination(_state(planets={}, game_over=False)) is False
    assert compute_termination(_state(planets={}, game_over=True)) is True


def test_termination_ends_when_controlled_player_is_eliminated():
    assert compute_termination(_state(planets={}, game_over=False), controlled_player_id=1) is True
    assert compute_termination(_state(game_over=False), controlled_player_id=1) is False
    assert compute_termination(_state(planets={}, game_over=True), controlled_player_id=1) is True


def test_reward_handles_missing_and_none_values():
    prev = _state(planets={'1': {'population': None, 'pollution': None, 'max_pop': None}})
    curr = _state(planets={'1': {'population': 2, 'pollution': 1, 'max_pop': 10}})
    reward = compute_reward(prev, curr)
    assert isinstance(reward, float)
    assert reward > 0
    assert reward == 2.0 * 1.0 - 0.1


def test_reward_counts_each_event_once():
    prev = _state(planets={'1': {'population': 2, 'pollution': 0}}, techs=[])
    curr = _state(
        planets={
            '1': {'population': 4, 'pollution': 0},
            '2': {'population': 1, 'pollution': 0},
        },
        techs=['Research Lab'],
    )
    prev_c = compute_empire_components(prev)
    curr_c = compute_empire_components(curr)
    expected = (
        (curr_c['population'] - prev_c['population'])
        + (curr_c['planets'] - prev_c['planets']) * 5.0
        + (curr_c['techs'] - prev_c['techs']) * 3.0
    )
    assert compute_reward(prev, curr) == expected


def test_gae_bootstraps_on_truncation_and_not_terminal():
    rewards = [1.0]
    values = [0.5]
    trunc_adv, _ = compute_gae(rewards, values, 0.99, 0.95, [0], bootstrap_value=2.0)
    term_adv, _ = compute_gae(rewards, values, 0.99, 0.95, [1], bootstrap_value=2.0)
    assert trunc_adv[0] > term_adv[0]
    assert trunc_adv[0] == 1.0 + 0.99 * 2.0 - 0.5


class _Resp:
    def __init__(self, payload):
        self.payload = json.dumps(payload).encode()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self):
        return self.payload


def test_eval_win_rate_is_per_game_and_uses_server_winner():
    responses = [
        _Resp({}),
        _Resp({'turn': 1, 'planets': {'owned': {'1': {}}}}),
        _Resp({
            'turn': 2,
            'gameOver': True,
            'winner': {'id': 1, 'name': 'Player'},
            'planets': {'owned': {'1': {}}},
        }),
    ]
    with patch.object(eval_mod.urllib.request, 'urlopen', side_effect=responses), \
            patch.object(eval_mod, 'TRUNCATION_TURNS', 5):
        result = eval_mod.start_games('http://test', num_games=1)
    assert result['win_rate'] == 1.0
    assert result['avg_turns'] == 2


def test_eval_losing_game_marks_loss():
    responses = [
        _Resp({}),
        _Resp({
            'turn': 1,
            'gameOver': True,
            'winner': {'id': 2, 'name': 'Opponent'},
            'planets': {'owned': {}},
        }),
    ]
    with patch.object(eval_mod.urllib.request, 'urlopen', side_effect=responses), \
            patch.object(eval_mod, 'TRUNCATION_TURNS', 2):
        result = eval_mod.start_games('http://test', num_games=1)
    assert result['win_rate'] == 0.0


def test_eval_handles_pending_treaty_offer():
    responses = [
        _Resp({}),
        _Resp({
            'turn': 1,
            'planets': {'owned': {'1': {}}},
            'pendingTreatyOffers': [{'id': 7, 'informational': False}],
        }),
        _Resp({
            'turn': 2,
            'gameOver': True,
            'winner': {'id': 1, 'name': 'Player'},
            'planets': {'owned': {'1': {}}},
        }),
    ]
    with patch.object(eval_mod.urllib.request, 'urlopen', side_effect=responses), \
            patch.object(eval_mod, 'TRUNCATION_TURNS', 5):
        result = eval_mod.start_games('http://test', num_games=1)
    assert result['win_rate'] == 1.0
    assert result['avg_turns'] == 2

def test_eval_error_does_not_leave_owned_unbound():
    with patch.object(eval_mod.urllib.request, 'urlopen', side_effect=OSError('down')), \
            patch.object(eval_mod, 'TRUNCATION_TURNS', 2):
        result = eval_mod.start_games('http://test', num_games=1)
    assert result['games'] == 1
    assert result['win_rate'] == 0


def test_eval_detects_non_advancing_turn():
    responses = [
        _Resp({}),
        _Resp({'turn': 1, 'planets': {'owned': {'1': {}}}}),
        _Resp({'turn': 1, 'planets': {'owned': {'1': {}}}}),
    ]
    with patch.object(eval_mod.urllib.request, 'urlopen', side_effect=responses), \
            patch.object(eval_mod, 'TRUNCATION_TURNS', 5):
        result = eval_mod.start_games('http://test', num_games=1)
    assert result['win_rate'] == 0.0


def test_explicit_difficulties_controls_player():
    from src.game_env import explicit_difficulties

    assert explicit_difficulties(3, 1) == ['human', 'medium', 'medium']
    assert explicit_difficulties(3, 2) == ['medium', 'human', 'medium']


def test_game_env_reports_non_advancing_turn_explicitly():
    from unittest.mock import patch as mock_patch
    from src.game_env import GameEnv

    env = GameEnv(server_url='http://test')
    env.player_id = 1
    env.prev_state = _state(turn=4)
    env._observe = lambda: (None, None, None, 0)
    with mock_patch('src.game_env._apply_and_advance_turn', return_value=_state(turn=4)):
        obs, reward, terminated, truncated, info = env.step(np.array([], dtype=int))
    assert terminated is True
    assert truncated is False
    assert reward < 0
    assert 'did not advance' in info['error']


def test_apply_and_advance_turn_uses_generated_slider_keys():
    from unittest.mock import patch as mock_patch
    from src import game_env
    from src.config import SLIDER_KEYS

    calls = []

    def fake_post(url, payload, timeout=30):
        calls.append((url, payload))
        if url.endswith('/api/store_user_input'):
            return {'message': 'ok'}
        return {
            'turn': 2,
            'currentPlayer': 1,
            'players': {'player': {'1': {'gdp': 1}}, 'opponents': {}},
            'planets': {'owned': {}, 'explored': {}},
            'ships': {'own': [], 'detected': [], 'spotted': []},
            'research': {},
            'config': {},
        }

    action = {
        'type': 'setPlanetSliders',
        'planetId': 1,
        **{key: 20 for key in SLIDER_KEYS},
        'focus': SLIDER_KEYS[0],
    }
    with mock_patch.object(game_env, '_post_json', side_effect=fake_post):
        game_env._apply_and_advance_turn('http://test', 1, [action])

    store_call = next(call for call in calls if call[0].endswith('/api/store_user_input'))
    planet_updates = store_call[1]['planets']['1']
    for key in SLIDER_KEYS:
        assert planet_updates[key] == 20
