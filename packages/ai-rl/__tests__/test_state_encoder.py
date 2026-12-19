import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from src.config import MAX_PLANETS
from src.game_env import _to_ai_state
from src.state_encoder import (
    ENEMY_FEAT_DIM,
    PLANET_FEAT_DIM,
    PLAYER_FEAT_DIM,
    encode_player_features,
    encode_state,
)


def _sample_state(gdp=123.0, research_points=45.0):
    return {
        'turn': 3,
        'player': {
            'gdp': gdp,
            'research': 2.0,
            'research_per_capita': 1.5,
            'industry_per_capita': 10.0,
            'pop_growth': 0.07,
            'waste': 1.0,
            'industry_cost': 10.0,
            'defense_cost': 500.0,
            'detection_range': 0.05,
            'ship_detection_range': 0.01,
            'ftl_speed': 0.0125,
            'max_ship_range': 0.1,
            'research_points': research_points,
        },
        'planets': {
            '1': {
                'star_id': 1,
                'population': 5.0,
                'industry': 20.0,
                'defense': 10.0,
                'shipResources': 50,
                'defenseResources': 0,
                'industryResources': 50,
                'ecoResources': 0,
                'researchResources': 0,
                'pollution': 0,
                'max_pop': 9.6,
                'environment': 'terran',
                'size': 'medium',
                'special': 'none',
                'focus': 'industryResources',
                'stats': {
                    'current_gdp': 50,
                    'useable_industry': 20,
                    'max_industry': 20,
                    'clean_eco_cost': 0,
                    'bonus': {'gdp': 1, 'research': 1, 'pop_growth': 0.07},
                },
            }
        },
        'exploredPlanets': {},
        'ships': [],
        'detectedEnemyShips': [],
        'spottedEnemyShips': [],
        'opponents': {},
        'stars': [{'id': 1, 'x': 0.5, 'y': 0.5}],
        'research': {
            'researchedTechIds': [],
            'researchPerTurn': 3.0,
        },
    }


def test_feature_dimensions_are_defined_and_consistent():
    assert PLAYER_FEAT_DIM == 21
    assert ENEMY_FEAT_DIM == 3
    assert PLANET_FEAT_DIM == 51


def test_to_ai_state_unwraps_current_player():
    game_data = {
        'turn': 4,
        'currentPlayer': 1,
        'players': {
            'player': {'1': {'gdp': 123, 'research_points': 45}},
            'opponents': {},
        },
        'planets': {'owned': {}, 'explored': {}},
        'ships': {'own': [], 'detected': [], 'spotted': []},
        'research': {},
        'config': {},
    }
    state = _to_ai_state(game_data)
    assert state['player']['gdp'] == 123
    assert state['player']['research_points'] == 45


def test_to_ai_state_forwards_planet_config():
    game_data = {
        'players': {'player': {'1': {'gdp': 1}}, 'opponents': {}},
        'planets': {'owned': {}, 'explored': {}},
        'ships': {'own': [], 'detected': [], 'spotted': []},
        'config': {
            'planetEnvironments': [{'environment': 'terran'}],
            'planetSizes': [{'size': 'medium'}],
            'planetSpecials': [{'special': 'none'}],
        },
    }
    state = _to_ai_state(game_data)
    assert state['planetEnvironments'] == [{'environment': 'terran'}]
    assert state['planetSizes'] == [{'size': 'medium'}]
    assert state['planetSpecials'] == [{'special': 'none'}]


def test_encode_state_uses_stable_dimensions_and_real_player_values():
    state = _sample_state()
    player_feats, planet_feats, enemy_feats, num_planets = encode_state(state)

    assert player_feats.shape == (PLAYER_FEAT_DIM,)
    assert planet_feats.shape == (MAX_PLANETS, PLANET_FEAT_DIM)
    assert enemy_feats.shape == (ENEMY_FEAT_DIM,)
    assert num_planets == 1

    changed = encode_player_features(_sample_state(gdp=999.0, research_points=999.0))
    assert not np.array_equal(encode_player_features(state), changed)


def test_encode_state_uses_configured_special_ordering():
    from src.state_encoder import (
        DEFAULT_ENV_ORDER,
        DEFAULT_SIZE_ORDER,
        _encoding_maps,
    )

    specials = list(reversed(['none', 'ultra-poor', 'poor', 'rich', 'ultra-rich',
                              'inspiring', 'orion', 'hostile', 'fertile', 'gaia']))
    state = _sample_state()
    state['planetSpecials'] = [{'special': name} for name in specials]
    _, _, special_order = _encoding_maps(state)
    assert special_order == specials
    assert 'inspiring' in special_order
    assert 'artifacts' not in special_order

    player_feats, planet_feats, enemy_feats, _ = encode_state(state)
    assert player_feats.shape == (PLAYER_FEAT_DIM,)
    assert planet_feats.shape == (MAX_PLANETS, PLANET_FEAT_DIM)
    assert len(DEFAULT_ENV_ORDER) == 13
    assert len(DEFAULT_SIZE_ORDER) == 5
