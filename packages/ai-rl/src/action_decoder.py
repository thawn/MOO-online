"""Categorical slider-key policy distribution and action decoding.

Each planet has a categorical distribution over the five slider keys. PPO
samples one index per planet and stores the index plus its log probability.
Training and inference both decode indices through `decode_action_indices`,
producing a SetPlanetSliders action whose five values are a one-hot 0/100
allocation (always summing to exactly 100).
"""

from typing import Dict, Any, List, Optional, Tuple

import numpy as np

from .config import SLIDER_KEYS


def slider_probabilities(logits: np.ndarray) -> np.ndarray:
    """Normalize per-planet logits into probabilities summing to 1."""
    arr = np.asarray(logits, dtype=np.float64)
    if arr.size == 0:
        return np.zeros((0, len(SLIDER_KEYS)), dtype=np.float64)
    if arr.ndim == 1:
        arr = arr.reshape(1, -1)
    shifted = arr - np.max(arr, axis=-1, keepdims=True)
    exp = np.exp(shifted)
    return exp / np.sum(exp, axis=-1, keepdims=True)


def sample_action_indices(
    logits: np.ndarray,
    num_planets: int,
    rng: Optional[np.random.Generator] = None,
) -> Tuple[np.ndarray, np.ndarray]:
    """Sample one slider-key index per valid planet.

    Returns (indices, log_probs), both shaped (num_planets,).
    """
    num_planets = max(0, min(int(num_planets), int(np.asarray(logits).shape[0])))
    if num_planets == 0:
        return np.zeros((0,), dtype=np.int64), np.zeros((0,), dtype=np.float64)
    probs = slider_probabilities(np.asarray(logits)[:num_planets])
    generator = rng or np.random.default_rng()
    indices = np.array(
        [generator.choice(len(SLIDER_KEYS), p=probs[i]) for i in range(num_planets)],
        dtype=np.int64,
    )
    log_probs = np.log(probs[np.arange(num_planets), indices] + 1e-12)
    return indices, log_probs


def argmax_action_indices(logits: np.ndarray, num_planets: int) -> np.ndarray:
    arr = np.asarray(logits)
    count = max(0, min(int(num_planets), int(arr.shape[0])))
    if count == 0:
        return np.zeros((0,), dtype=np.int64)
    return np.argmax(arr[:count], axis=-1).astype(np.int64)


def action_log_probs(
    logits: np.ndarray,
    indices: np.ndarray,
    num_planets: int,
) -> np.ndarray:
    """Log probability of each sampled action index under the current policy."""
    count = max(0, min(int(num_planets), int(np.asarray(logits).shape[0])))
    if count == 0:
        return np.zeros((0,), dtype=np.float64)
    probs = slider_probabilities(np.asarray(logits)[:count])
    idx = np.asarray(indices, dtype=np.int64)[:count]
    return np.log(probs[np.arange(count), idx] + 1e-12)


def decode_action_indices(
    indices: np.ndarray,
    state_planets: Dict[str, Any],
) -> List[Dict[str, Any]]:
    """Decode slider-key indices into SetPlanetSliders actions (values sum to 100)."""
    actions: List[Dict[str, Any]] = []
    planet_ids = list(state_planets.keys())
    index_list = np.asarray(indices, dtype=np.int64).reshape(-1)
    for i, pid in enumerate(planet_ids):
        if i >= len(index_list):
            break
        selected = int(index_list[i]) % len(SLIDER_KEYS)
        focus_key = SLIDER_KEYS[selected]
        planet = state_planets[pid]
        sliders = {key: (100 if j == selected else 0) for j, key in enumerate(SLIDER_KEYS)}
        if all(abs(sliders[key] - planet.get(key, 0)) < 1.0 for key in SLIDER_KEYS):
            continue
        actions.append({
            'type': 'setPlanetSliders',
            'planetId': int(pid),
            **sliders,
            'focus': focus_key,
        })
    return actions


def decode_actions(
    logits: np.ndarray,
    state_planets: Dict[str, Any],
    indices: Optional[np.ndarray] = None,
) -> List[Dict[str, Any]]:
    """Decode policy output (argmax indices or provided sampled indices) to actions."""
    if indices is None:
        indices = argmax_action_indices(logits, len(state_planets))
    return decode_action_indices(indices, state_planets)
