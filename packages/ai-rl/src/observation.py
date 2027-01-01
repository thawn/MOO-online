"""Shared observation DTO and feature layout for the RL agent.

This module is the single contract used by the game environment, state
encoder, inference server, and model.
"""

from typing import Any, Dict, List, Optional, Tuple, TypedDict

from .config import (
    MAX_PLANETS,
    PLANET_ENVIRONMENTS,
    PLANET_SIZES,
    PLANET_SPECIALS,
    SLIDER_KEYS,
    SLIDER_DIM,
)

ENV_ORDER: Tuple[str, ...] = PLANET_ENVIRONMENTS
SIZE_ORDER: Tuple[str, ...] = PLANET_SIZES
SPECIAL_ORDER: Tuple[str, ...] = PLANET_SPECIALS

FOCUS_MAP = {key: i for i, key in enumerate(SLIDER_KEYS)}
FOCUS_DIM = len(FOCUS_MAP)
ENV_DIM = len(ENV_ORDER)
SIZE_DIM = len(SIZE_ORDER)
SPECIAL_DIM = len(SPECIAL_ORDER)

PLAYER_FEATURE_NAMES: Tuple[str, ...] = (
    "gdp",
    "research",
    "research_per_capita",
    "industry_per_capita",
    "pop_growth",
    "waste",
    "industry_cost",
    "defense_cost",
    "detection_range",
    "ship_detection_range",
    "ftl_speed",
    "max_ship_range",
    "research_points",
    "turn",
    "total_pop",
    "total_industry",
    "total_defense",
    "planet_count",
    "ship_count",
    "tech_count",
    "research_per_turn",
)
PLAYER_FEAT_DIM = len(PLAYER_FEATURE_NAMES)

ENEMY_FEATURE_NAMES: Tuple[str, ...] = (
    "enemy_ship_count",
    "close_enemies",
    "opponent_count",
)
ENEMY_FEAT_DIM = len(ENEMY_FEATURE_NAMES)

PLANET_BASE_FEATURE_NAMES: Tuple[str, ...] = (
    "ship_resources",
    "defense_resources",
    "industry_resources",
    "eco_resources",
    "research_resources",
    "population_ratio",
    "industry_ratio",
    "defense_ratio",
    "pollution_ratio",
    "max_pop_scaled",
    "gdp_ratio",
    "useable_industry_ratio",
    "max_industry_scaled",
    "clean_eco_ratio",
    "bonus_gdp",
    "bonus_research",
    "bonus_pop_growth",
)
PLANET_TAIL_FEATURE_NAMES: Tuple[str, ...] = ("owned",)
PLANET_FEAT_BASE = len(PLANET_BASE_FEATURE_NAMES)
PLANET_FEAT_DIM = (
    PLANET_FEAT_BASE
    + ENV_DIM
    + SIZE_DIM
    + SPECIAL_DIM
    + FOCUS_DIM
    + len(PLANET_TAIL_FEATURE_NAMES)
)

REQUIRED_STATE_KEYS = (
    "player",
    "planets",
    "ships",
    "research",
)


class ObservationState(TypedDict, total=False):
    """Normalized AiGameState passed from server response to encoder/model."""

    turn: int
    player: Dict[str, Any]
    opponents: Dict[str, Any]
    stars: List[Dict[str, Any]]
    planets: Dict[str, Dict[str, Any]]
    exploredPlanets: Dict[str, Dict[str, Any]]
    exploredStarIds: List[int]
    ships: List[Dict[str, Any]]
    detectedEnemyShips: List[Dict[str, Any]]
    spottedEnemyShips: List[Dict[str, Any]]
    research: Dict[str, Any]
    shipDesigns: List[Dict[str, Any]]
    shipBuildQueues: Dict[str, List[Dict[str, Any]]]
    hullSizes: List[Dict[str, Any]]
    shipComponents: List[Dict[str, Any]]
    planetEnvironments: List[Dict[str, Any]]
    planetSizes: List[Dict[str, Any]]
    planetSpecials: List[Dict[str, Any]]
    starTypes: List[Dict[str, Any]]
    gameOver: bool
    victoryType: Optional[str]
    winner: Optional[Dict[str, Any]]
    pendingTreatyOffers: List[Dict[str, Any]]


def validate_observation_state(state: Dict[str, Any]) -> ObservationState:
    """Validate the minimal observation contract before encoding."""
    if not isinstance(state, dict):
        raise ValueError("Observation state must be a JSON object")
    missing = [key for key in REQUIRED_STATE_KEYS if key not in state]
    if missing:
        raise ValueError(f"Observation state is missing required fields: {', '.join(missing)}")
    if not isinstance(state.get("player"), dict):
        raise ValueError("Observation state 'player' must be an object")
    if not isinstance(state.get("planets"), dict):
        raise ValueError("Observation state 'planets' must be an object")
    if not isinstance(state.get("ships"), list):
        raise ValueError("Observation state 'ships' must be a list")
    if not isinstance(state.get("research"), dict):
        raise ValueError("Observation state 'research' must be an object")
    return state  # type: ignore[return-value]


def validate_config_ordering(
    state: Dict[str, Any],
) -> Tuple[List[str], List[str], List[str]]:
    """Return the canonical ordering, rejecting config that disagrees with the generated contract."""
    env_rows = state.get("planetEnvironments") or []
    size_rows = state.get("planetSizes") or []
    special_rows = state.get("planetSpecials") or []

    def names(rows, field, expected):
        if not rows:
            return list(expected)
        if not isinstance(rows, list):
            raise ValueError(f"Observation config {field} rows must be a list")
        actual = [row.get(field) for row in rows]
        if (
            len(actual) != len(expected)
            or any(not isinstance(name, str) for name in actual)
            or set(actual) != set(expected)
        ):
            raise ValueError(
                f"Observation config {field} rows do not match generated schema order"
            )
        # Preserve canonical generated order regardless of DB response order.
        return list(expected)

    env_order = names(env_rows, "environment", ENV_ORDER)
    size_order = names(size_rows, "size", SIZE_ORDER)
    special_order = names(special_rows, "special", SPECIAL_ORDER)
    return env_order, size_order, special_order


def to_observation_state(game_data: Dict[str, Any]) -> ObservationState:
    """Convert a GameStateResponse payload into the shared observation DTO."""
    planets: Dict[str, Any] = {}
    for pid, planet in game_data.get("planets", {}).get("owned", {}).items():
        planets[pid] = planet
    explored: Dict[str, Any] = {}
    for pid, planet in game_data.get("planets", {}).get("explored", {}).items():
        explored[pid] = planet

    player_data = game_data.get("players", {}).get("player", {})
    if not isinstance(player_data, dict) or not player_data:
        raise ValueError("Game state is missing current player data")
    current_id = game_data.get("currentPlayer")
    if current_id is not None and str(current_id) in player_data:
        current_player = player_data[str(current_id)]
    elif len(player_data) == 1:
        current_player = next(iter(player_data.values()))
    else:
        raise ValueError(f"Cannot determine current player from keys {list(player_data)}")
    if not isinstance(current_player, dict):
        raise ValueError("Current player data is not an object")

    config = game_data.get("config", {})
    return {
        "turn": game_data.get("turn", 0),
        "player": current_player,
        "opponents": {
            str(k): v for k, v in game_data.get("players", {}).get("opponents", {}).items()
        },
        "stars": game_data.get("stars", []),
        "planets": planets,
        "exploredPlanets": explored,
        "ships": game_data.get("ships", {}).get("own", []),
        "detectedEnemyShips": game_data.get("ships", {}).get("detected", []),
        "spottedEnemyShips": game_data.get("ships", {}).get("spotted", []),
        "research": game_data.get("research", {}),
        "shipDesigns": config.get("shipDesigns", []),
        "shipBuildQueues": config.get("shipBuildQueues", {}),
        "hullSizes": config.get("hullSizes", []),
        "shipComponents": config.get("shipComponents", []),
        "planetEnvironments": config.get("planetEnvironments", []),
        "planetSizes": config.get("planetSizes", []),
        "planetSpecials": config.get("planetSpecials", []),
        "starTypes": config.get("starTypes", []),
        "gameOver": bool(game_data.get("gameOver", False)),
        "victoryType": game_data.get("victoryType"),
        "winner": game_data.get("winner"),
        "pendingTreatyOffers": game_data.get("pendingTreatyOffers", []),
    }
