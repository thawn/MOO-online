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

    Returns list of AiAction dicts.
    """
    actions = []
    planet_ids = list(state_planets.keys())

    for i, pid in enumerate(planet_ids):
        if i >= logits.shape[0]:
            break

        raw = logits[i]
        probs = project_simplex(raw)
        slider_values = np.round(probs * 100).astype(float)

        total = slider_values.sum()
        if abs(total - 100) > 0.01:
            # Adjust to sum to exactly 100
            diff = 100 - total
            if diff > 0:
                idx = np.argmax(slider_values)
            else:
                idx = np.argmin(slider_values)
            slider_values[idx] += diff

        planet = state_planets[pid]
        # Skip if not meaningfully different
        current = np.array([
            planet.get('shipResources', 0),
            planet.get('defenseResources', 0),
            planet.get('industryResources', 0),
            planet.get('ecoResources', 0),
            planet.get('researchResources', 0),
        ], dtype=float)
        if np.abs(slider_values - current).max() < 1.0:
            continue

        # Determine focus as the slider with highest value
        focus_idx = int(np.argmax(slider_values))
        focus_keys = ['shipResources', 'defenseResources', 'industryResources',
                       'ecoResources', 'researchResources']
        focus = focus_keys[focus_idx]

        actions.append({
            'type': 'setPlanetSliders',
            'planetId': int(pid),
            'shipResources': float(slider_values[0]),
            'defenseResources': float(slider_values[1]),
            'industryResources': float(slider_values[2]),
            'ecoResources': float(slider_values[3]),
            'researchResources': float(slider_values[4]),
            'focus': focus,
        })

    return actions


def decode_actions(logits: np.ndarray, state_planets: Dict) -> List[Dict[str, Any]]:
    """Decode model output to AiAction[]."""
    return decode_slider_logits(logits, state_planets)
