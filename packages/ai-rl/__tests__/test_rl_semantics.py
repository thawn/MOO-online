"""Tests for reward/truncation semantics and evaluation bookkeeping."""

import io
import json
import os
import sys
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from src.reward import compute_reward, compute_termination
from src.train import compute_gae
from src import eval as eval_mod


def _state(turn=0, planets=None):
    if planets is None:
        planets = {'1': {'population': 1, 'pollution': 0, 'max_pop': 10}}
    return {'turn': turn, 'planets': planets, 'research': {'researchedTechIds': []}}


def test_termination_only_on_no_planets():
    assert compute_termination(_state(turn=999)) is False
    assert compute_termination(_state(planets={})) is True


def test_reward_handles_missing_and_none_values():
    prev = _state(planets={'1': {'population': None, 'pollution': None, 'max_pop': None}})
    curr = _state(planets={'1': {'population': 2, 'pollution': 1, 'max_pop': 10}})
    reward = compute_reward(prev, curr)
    assert isinstance(reward, float)
    assert reward > 0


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


def test_eval_win_rate_is_per_game_and_uses_truncation():
    responses = [
        _Resp({}),
        _Resp({'turn': 1, 'planets': {'owned': {'1': {}}}}),
        _Resp({'turn': 2, 'planets': {'owned': {'1': {}}}}),
    ]
    with patch.object(eval_mod.urllib.request, 'urlopen', side_effect=responses), \
            patch.object(eval_mod, 'TRUNCATION_TURNS', 2):
        result = eval_mod.start_games('http://test', num_games=1)
    assert result['win_rate'] == 1.0
    assert result['avg_turns'] == 2


def test_eval_losing_game_marks_loss():
    responses = [
        _Resp({}),
        _Resp({'turn': 1, 'planets': {'owned': {}}}),
    ]
    with patch.object(eval_mod.urllib.request, 'urlopen', side_effect=responses), \
            patch.object(eval_mod, 'TRUNCATION_TURNS', 2):
        result = eval_mod.start_games('http://test', num_games=1)
    assert result['win_rate'] == 0.0


def test_eval_error_does_not_leave_owned_unbound():
    with patch.object(eval_mod.urllib.request, 'urlopen', side_effect=OSError('down')), \
            patch.object(eval_mod, 'TRUNCATION_TURNS', 2):
        result = eval_mod.start_games('http://test', num_games=1)
    assert result['games'] == 1
    assert result['win_rate'] == 0
