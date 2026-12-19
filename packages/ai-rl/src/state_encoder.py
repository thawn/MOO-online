"""Convert AiGameState JSON to fixed-size tensor for the model."""

import numpy as np
from typing import Dict, Any, Tuple

from .config import MAX_PLANETS, SLIDER_KEYS

# Fallback ordering matching schema.sql. Actual ordering is taken from the
# game config forwarded in the state when available.
DEFAULT_ENV_ORDER = [
    'radiated', 'toxic', 'inferno', 'dead', 'tundra', 'barren', 'minimal',
    'desert', 'steppe', 'arid', 'ocean', 'terran', 'gaia',
]
DEFAULT_SIZE_ORDER = ['tiny', 'small', 'medium', 'large', 'huge']
DEFAULT_SPECIAL_ORDER = ['none', 'ultra-poor', 'poor', 'rich', 'ultra-rich',
                         'inspiring', 'orion', 'hostile', 'fertile', 'gaia']

FOCUS_MAP = {key: i for i, key in enumerate(SLIDER_KEYS)}
FOCUS_DIM = len(FOCUS_MAP)

ENV_DIM = len(DEFAULT_ENV_ORDER)
SIZE_DIM = len(DEFAULT_SIZE_ORDER)
SPECIAL_DIM = len(DEFAULT_SPECIAL_ORDER)

# Planet feature vector dimension:
# [5 sliders, 12 derived metrics, env one-hot, size one-hot,
#  special bits, focus one-hot, owned]
PLANET_FEAT_BASE = 18
PLAYER_FEAT_DIM = 21
ENEMY_FEAT_DIM = 3
PLANET_FEAT_DIM = (
    PLANET_FEAT_BASE
    + ENV_DIM
    + SIZE_DIM
    + SPECIAL_DIM
    + FOCUS_DIM
)


def _config_names(state: Dict, key: str, field: str, fallback: list) -> list:
    rows = state.get(key, [])
    if rows and isinstance(rows, list):
        names = [row[field] for row in rows]
    else:
        names = list(fallback)
    if len(names) != len(fallback):
        raise ValueError(
            f"Unexpected {key} length {len(names)}; expected {len(fallback)} "
            f"to match feature dimension {PLANET_FEAT_DIM}"
        )
    return names


def _encoding_maps(state: Dict) -> Tuple[Dict[str, int], Dict[str, int], list]:
    env_order = _config_names(state, 'planetEnvironments', 'environment', DEFAULT_ENV_ORDER)
    size_order = _config_names(state, 'planetSizes', 'size', DEFAULT_SIZE_ORDER)
    special_order = _config_names(state, 'planetSpecials', 'special', DEFAULT_SPECIAL_ORDER)
    return (
        {name: i for i, name in enumerate(env_order)},
        {name: i for i, name in enumerate(size_order)},
        special_order,
    )


def _one_hot(value: str, mapping: Dict[str, int]) -> np.ndarray:
    dim = len(mapping)
    vec = np.zeros(dim, dtype=np.float32)
    if value in mapping:
        vec[mapping[value]] = 1.0
    return vec


def _special_bits(special: str, special_order: list) -> np.ndarray:
    specials = [s.strip() for s in special.split(',') if s.strip()]
    bits = np.zeros(len(special_order), dtype=np.float32)
    for i, s in enumerate(special_order):
        if s in specials:
            bits[i] = 1.0
    return bits


def _safe(v: Any, default: float = 0.0) -> float:
    if v is None:
        return default
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def encode_player_features(state: Dict) -> np.ndarray:
    """Encode player-level aggregate stats into a dense vector."""
    player = state['player']
    planets = state['planets']
    research = state['research']

    total_pop = sum(p['population'] for p in planets.values())
    total_industry = sum(p['industry'] for p in planets.values())
    total_defense = sum(p['defense'] for p in planets.values())
    planet_count = len(planets)
    ship_count = len(state['ships'])
    tech_count = len(research['researchedTechIds'])

    feats = np.array([
        _safe(player.get('gdp'), 1.0),
        _safe(player.get('research'), 1.0),
        _safe(player.get('research_per_capita'), 1.0),
        _safe(player.get('industry_per_capita'), 10.0),
        _safe(player.get('pop_growth'), 0.07),
        _safe(player.get('waste'), 1.0),
        _safe(player.get('industry_cost'), 10.0),
        _safe(player.get('defense_cost'), 1000.0),
        _safe(player.get('detection_range'), 0.05),
        _safe(player.get('ship_detection_range'), 0.01),
        _safe(player.get('ftl_speed'), 0.01),
        _safe(player.get('max_ship_range'), 0.1),
        _safe(player.get('research_points'), 0.0),
        _safe(state.get('turn'), 0.0),
        total_pop,
        total_industry,
        total_defense,
        planet_count,
        ship_count,
        tech_count,
        _safe(research.get('researchPerTurn'), 0.0),
    ], dtype=np.float32)

    return feats


def _normalize_player_feats(feats: np.ndarray) -> np.ndarray:
    """Clip and log-scale player features for stability."""
    return np.clip(np.log1p(np.abs(feats)), -5, 5) * np.sign(feats)


def encode_planet(
    p: Dict,
    owned: bool,
    env_map: Dict[str, int],
    size_map: Dict[str, int],
    special_order: list,
) -> np.ndarray:
    """Encode a single planet into a feature vector."""
    stats = p.get('stats', {})

    ship_r = _safe(p.get('shipResources'), 0) / 100.0
    def_r = _safe(p.get('defenseResources'), 0) / 100.0
    ind_r = _safe(p.get('industryResources'), 0) / 100.0
    eco_r = _safe(p.get('ecoResources'), 0) / 100.0
    res_r = _safe(p.get('researchResources'), 0) / 100.0

    pop = _safe(p.get('population'), 0)
    industry = _safe(p.get('industry'), 0)
    defense = _safe(p.get('defense'), 0)
    pollution = _safe(p.get('pollution'), 0)
    max_pop = _safe(p.get('max_pop'), 1)

    current_gdp = _safe(stats.get('current_gdp'), 0)
    useable_ind = _safe(stats.get('useable_industry'), 0)
    max_ind = _safe(stats.get('max_industry'), 1)
    clean_eco = _safe(stats.get('clean_eco_cost'), 0)
    bonus_gdp = _safe(stats.get('bonus', {}).get('gdp'), 1)
    bonus_res = _safe(stats.get('bonus', {}).get('research'), 1)
    bonus_pop = _safe(stats.get('bonus', {}).get('pop_growth'), 0.07)

    env_oh = _one_hot(p.get('environment', 'barren'), env_map)
    size_oh = _one_hot(p.get('size', 'medium'), size_map)
    spec_bits = _special_bits(p.get('special', 'none'), special_order)
    focus_oh = _one_hot(p.get('focus', 'industryResources'), FOCUS_MAP)

    feats = np.concatenate([
        [ship_r, def_r, ind_r, eco_r, res_r],
        [_safe(pop, 0) / max(1, max_pop),
         _safe(industry, 0) / max(1, max_ind),
         _safe(defense, 0) / max(1, 1000),
         _safe(pollution, 0) / max(1, max_pop),
         _safe(p.get('max_pop'), 0) / 100.0,
         _safe(current_gdp, 0) / max(1, pop * 100),
         _safe(useable_ind, 0) / max(1, max_ind),
         _safe(stats.get('max_industry'), 0) / 100.0,
         _safe(clean_eco, 0) / max(1, current_gdp) if current_gdp else 0,
         bonus_gdp, bonus_res, bonus_pop],
        env_oh,
        size_oh,
        spec_bits,
        focus_oh,
        [1.0 if owned else 0.0],
    ])

    return feats


def encode_enemy_summary(state: Dict) -> np.ndarray:
    """Summarize enemy information into a fixed-size vector."""
    detected = state.get('detectedEnemyShips', [])
    spotted = state.get('spottedEnemyShips', [])
    opponents = state.get('opponents', {})
    stars = state.get('stars', [])

    enemy_ship_count = len(detected) + len(spotted)
    opponent_count = len(opponents)

    # Compute avg detection range for this player
    player = state.get('player', {})
    det_range = _safe(player.get('detection_range'), 0.05)

    # Count enemies close to owned stars
    owned_planets = state.get('planets', {})
    owned_star_ids = {p['star_id'] for p in owned_planets.values()}
    stars_map = {s['id']: s for s in stars}

    close_enemies = 0
    for ship in detected:
        if ship.get('location_type') == 'star':
            sid = ship.get('location_id')
            if sid in owned_star_ids:
                close_enemies += 1
            else:
                # Check distance
                for oid in owned_star_ids:
                    if oid in stars_map and sid in stars_map:
                        dx = stars_map[oid]['x'] - stars_map[sid]['x']
                        dy = stars_map[oid]['y'] - stars_map[sid]['y']
                        dist = (dx * dx + dy * dy) ** 0.5
                        if dist <= det_range * 2:
                            close_enemies += 1
                            break

    return np.array([
        enemy_ship_count / 10.0,
        close_enemies / 10.0,
        opponent_count / 8.0,
    ], dtype=np.float32)


def encode_state(state: Dict) -> Tuple[np.ndarray, np.ndarray, np.ndarray, int]:
    """
    Encode AiGameState into model input tensors.

    Returns:
        player_feats: (PLAYER_FEAT_DIM,) normalized player aggregates
        planet_feats: (MAX_PLANETS, PLANET_FEAT_DIM) padded planet features
        enemy_feats: (ENEMY_FEAT_DIM,) enemy summary
        num_planets: actual number of owned planets (for attention mask)
    """
    env_map, size_map, special_order = _encoding_maps(state)
    player_raw = encode_player_features(state)
    player_feats = _normalize_player_feats(player_raw)

    planets = list(state.get('planets', {}).values())
    num_planets = min(len(planets), MAX_PLANETS)

    planet_feats = np.zeros((MAX_PLANETS, PLANET_FEAT_DIM), dtype=np.float32)
    for i, p in enumerate(planets[:MAX_PLANETS]):
        planet_feats[i] = encode_planet(p, True, env_map, size_map, special_order)

    enemy_feats = encode_enemy_summary(state)

    return player_feats, planet_feats, enemy_feats, num_planets
