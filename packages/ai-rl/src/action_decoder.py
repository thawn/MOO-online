"""Decode model output tensors back to AiAction[] JSON."""

import numpy as np
from typing import Dict, Any, List

from .config import SLIDER_BUCKETS


def project_simplex(vec: np.ndarray) -> np.ndarray:
    """Project a vector onto the probability simplex (sum=1, non-negative)."""
    vec = np.maximum(vec, 0)
    s = vec.sum()
    if s < 1e-8:
        n = len(vec)
        return np.full(n, 1.0 / n)
    return vec / s


def decode_slider_logits(logits: np.ndarray, state_planets: Dict) -> List[Dict[str, Any]]:
    """
    Convert per-planet slider logits to SetPlanetSliders actions.

    logits: (num_planets, 5) — raw scores for each of 5 slider categories
    state_planets: the planets dict from AiGameState

    Returns list of AiAction dicts. Guarantee: all slider values are integers
    summing to exactly 100.
    """
    actions = []
    planet_ids = list(state_planets.keys())

    for i, pid in enumerate(planet_ids):
        if i >= logits.shape[0]:
            break

        raw = logits[i]
        probs = project_simplex(raw)
        slider_values = np.round(probs * 100).astype(int)

        total = int(slider_values.sum())
        diff = 100 - total
        if diff != 0:
            # Greedy adjustment: add/subtract 1 from the largest slider
            idx = np.argmax(slider_values)
            slider_values[idx] += diff

        planet = state_planets[pid]
        current = np.array([
            planet.get('shipResources', 0),
            planet.get('defenseResources', 0),
            planet.get('industryResources', 0),
            planet.get('ecoResources', 0),
            planet.get('researchResources', 0),
        ], dtype=float)
        if np.abs(slider_values - current).max() < 1.0:
            continue

        focus_idx = int(np.argmax(slider_values))
        focus_keys = ['shipResources', 'defenseResources', 'industryResources',
                       'ecoResources', 'researchResources']
        focus = focus_keys[focus_idx]

        actions.append({
            'type': 'setPlanetSliders',
            'planetId': int(pid),
            'shipResources': int(slider_values[0]),
            'defenseResources': int(slider_values[1]),
            'industryResources': int(slider_values[2]),
            'ecoResources': int(slider_values[3]),
            'researchResources': int(slider_values[4]),
            'focus': focus,
        })

    return actions


def decode_actions(logits: np.ndarray, state_planets: Dict) -> List[Dict[str, Any]]:
    """Decode model output to AiAction[]."""
    return decode_slider_logits(logits, state_planets)
