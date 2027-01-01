import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from src.config import (
    MAX_PLANETS,
    PLANET_ENVIRONMENTS,
    PLANET_SIZES,
    PLANET_SPECIALS,
    SLIDER_KEYS,
)
from src.game_env import _to_ai_state
from src.observation import (
    ENEMY_FEAT_DIM,
    FOCUS_DIM,
    PLANET_BASE_FEATURE_NAMES,
    PLANET_FEAT_BASE,
    PLANET_FEAT_DIM,
    PLANET_TAIL_FEATURE_NAMES,
    PLAYER_FEATURE_NAMES,
    PLAYER_FEAT_DIM,
    validate_config_ordering,
    validate_observation_state,
)
from src.state_encoder import (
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
    assert PLAYER_FEAT_DIM == len(PLAYER_FEATURE_NAMES) == 21
    assert ENEMY_FEAT_DIM == 3
    assert PLANET_FEAT_DIM == 51
    assert PLANET_FEAT_BASE == len(PLANET_BASE_FEATURE_NAMES) == 17
    assert PLANET_TAIL_FEATURE_NAMES == ('owned',)
    assert PLANET_FEAT_BASE + len(PLANET_ENVIRONMENTS) + len(PLANET_SIZES) + len(
        PLANET_SPECIALS
    ) + FOCUS_DIM + len(PLANET_TAIL_FEATURE_NAMES) == PLANET_FEAT_DIM
    assert 'owned' not in PLANET_BASE_FEATURE_NAMES
    assert len(SLIDER_KEYS) == 5
    assert validate_config_ordering(_sample_state()) == (
        list(PLANET_ENVIRONMENTS),
        list(PLANET_SIZES),
        list(PLANET_SPECIALS),
    )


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
        'turn': 5,
        'gameOver': True,
        'victoryType': 'conquest',
        'winner': {'id': 1, 'name': 'Winner'},
        'pendingTreatyOffers': [{'id': 1}],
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
    validate_observation_state(state)
    assert state['planetEnvironments'] == [{'environment': 'terran'}]
    assert state['planetSizes'] == [{'size': 'medium'}]
    assert state['planetSpecials'] == [{'special': 'none'}]
    assert state['gameOver'] is True
    assert state['winner'] == {'id': 1, 'name': 'Winner'}
    assert state['pendingTreatyOffers'] == [{'id': 1}]


def test_encode_state_uses_stable_dimensions_and_real_player_values():
    state = _sample_state()
    player_feats, planet_feats, enemy_feats, num_planets = encode_state(state)

    assert player_feats.shape == (PLAYER_FEAT_DIM,)
    assert planet_feats.shape == (MAX_PLANETS, PLANET_FEAT_DIM)
    assert enemy_feats.shape == (ENEMY_FEAT_DIM,)
    assert num_planets == 1

    changed = encode_player_features(_sample_state(gdp=999.0, research_points=999.0))
    assert not np.array_equal(encode_player_features(state), changed)


def test_encode_state_maps_shuffled_config_rows_to_canonical_order():
    from src.state_encoder import _encoding_maps

    canonical_state = _sample_state()
    canonical_state['planetEnvironments'] = [
        {'environment': name} for name in PLANET_ENVIRONMENTS
    ]
    canonical_state['planetSizes'] = [{'size': name} for name in PLANET_SIZES]
    canonical_state['planetSpecials'] = [{'special': name} for name in PLANET_SPECIALS]
    shuffled_state = _sample_state()
    shuffled_state['planetEnvironments'] = [
        {'environment': name} for name in reversed(PLANET_ENVIRONMENTS)
    ]
    shuffled_state['planetSizes'] = [{'size': name} for name in reversed(PLANET_SIZES)]
    shuffled_state['planetSpecials'] = [{'special': name} for name in reversed(PLANET_SPECIALS)]

    env_map, size_map, special_order = _encoding_maps(shuffled_state)
    assert env_map == {name: i for i, name in enumerate(PLANET_ENVIRONMENTS)}
    assert size_map == {name: i for i, name in enumerate(PLANET_SIZES)}
    assert special_order == list(PLANET_SPECIALS)
    assert 'inspiring' in special_order
    assert 'artifacts' not in special_order

    _, canonical_planets, _, _ = encode_state(canonical_state)
    _, shuffled_planets, _, _ = encode_state(shuffled_state)
    assert np.array_equal(canonical_planets, shuffled_planets)


def test_encode_state_rejects_config_with_unknown_or_missing_names():
    from src.state_encoder import _encoding_maps

    state = _sample_state()
    state['planetSpecials'] = [{'special': 'unknown-special'}]
    try:
        _encoding_maps(state)
    except ValueError as err:
        assert 'generated schema order' in str(err)
    else:
        raise AssertionError('expected unknown config name to raise')


def test_planet_feature_vector_length_and_owned_position_match_names():
    from src.state_encoder import encode_planet
    from src.observation import FOCUS_MAP

    state = _sample_state()
    planet = state['planets']['1']
    env_map = {name: i for i, name in enumerate(PLANET_ENVIRONMENTS)}
    size_map = {name: i for i, name in enumerate(PLANET_SIZES)}
    owned_vec = encode_planet(planet, True, env_map, size_map, list(PLANET_SPECIALS))
    unowned_vec = encode_planet(planet, False, env_map, size_map, list(PLANET_SPECIALS))
    assert owned_vec.shape == (PLANET_FEAT_DIM,)
    asserted_base = PLANET_FEAT_BASE + len(PLANET_ENVIRONMENTS) + len(PLANET_SIZES) + len(
        PLANET_SPECIALS
    ) + FOCUS_DIM
    assert asserted_base == PLANET_FEAT_DIM - 1
    assert owned_vec[asserted_base] == 1.0
    assert unowned_vec[asserted_base] == 0.0
    assert FOCUS_MAP['industryResources'] == 2
