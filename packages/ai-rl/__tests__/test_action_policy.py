import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from src.action_decoder import (
    action_log_probs,
    argmax_action_indices,
    decode_action_indices,
    decode_actions,
    sample_action_indices,
    slider_probabilities,
)
from src.config import SLIDER_KEYS


def _planets():
    return {
        '1': {
            'shipResources': 20,
            'defenseResources': 20,
            'industryResources': 20,
            'ecoResources': 20,
            'researchResources': 20,
        },
        '2': {
            'shipResources': 20,
            'defenseResources': 20,
            'industryResources': 20,
            'ecoResources': 20,
            'researchResources': 20,
        },
    }


def test_slider_probabilities_sum_to_one_per_planet():
    logits = np.array([[1.0, 2.0, 3.0, 0.0, -1.0], [0.0, 0.0, 0.0, 0.0, 0.0]])
    probs = slider_probabilities(logits)
    assert probs.shape == (2, len(SLIDER_KEYS))
    assert np.allclose(probs.sum(axis=1), 1.0)
    assert np.all(probs >= 0)


def test_sampled_indices_decode_to_valid_slider_allocation():
    logits = np.array([[0.0, 0.0, 10.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0, 10.0]])
    rng = np.random.default_rng(7)
    indices, log_probs = sample_action_indices(logits, 2, rng)
    assert indices.shape == (2,)
    assert log_probs.shape == (2,)
    assert indices[0] == 2
    assert indices[1] == 4

    actions = decode_action_indices(indices, _planets())
    assert len(actions) == 2
    for action in actions:
        values = [action[key] for key in SLIDER_KEYS]
        assert sum(values) == 100
        assert sorted(values) == [0, 0, 0, 0, 100]
        assert action['focus'] in SLIDER_KEYS


def test_action_log_probs_match_sampled_indices():
    logits = np.array([[0.0, 0.0, 0.0, 0.0, 0.0]])
    indices = np.array([3])
    probs = slider_probabilities(logits)
    assert np.isclose(action_log_probs(logits, indices, 1)[0], np.log(probs[0, 3]))


def test_inference_and_training_share_decoder():
    logits = np.array([[0.0, 0.0, 1.0, 0.0, 0.0]])
    indices = argmax_action_indices(logits, 1)
    assert decode_actions(logits, _planets()) == decode_action_indices(indices, _planets())
