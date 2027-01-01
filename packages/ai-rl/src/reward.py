"""Reward function: compute turn-by-turn reward signal for the RL agent.

Each metric/event is counted in exactly one component. Reward is the weighted
change in empire components minus a single pollution penalty; no separate
expansion, research, or critical-pollution bonuses are added because those
events are already reflected in the component deltas.
"""

from typing import Any, Dict, Optional

EMPIRE_COMPONENT_WEIGHTS = {
    'population': 1.0,
    'industry': 0.3,
    'defense': 0.01,
    'planets': 5.0,
    'techs': 3.0,
    'research_points': 0.05,
    'ship_hp': 0.1,
    'gdp': 0.05,
}

POLLUTION_PENALTY_PER_UNIT = 0.1


def _num(value: Any, default: float = 0.0) -> float:
    if value is None:
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def compute_empire_components(state: Dict[str, Any]) -> Dict[str, float]:
    """Compute each non-overlapping component of empire strength."""
    planets = state.get('planets', {})
    player = state.get('player', {})
    ships = state.get('ships', [])
    research = state.get('research', {})

    return {
        'population': sum(_num(p.get('population')) for p in planets.values()),
        'industry': sum(_num(p.get('industry')) for p in planets.values()),
        'defense': sum(_num(p.get('defense')) for p in planets.values()),
        'planets': float(len(planets)),
        'techs': float(len(research.get('researchedTechIds', []))),
        'research_points': _num(player.get('research_points')),
        'ship_hp': sum(_num(s.get('hp')) for s in ships),
        'gdp': sum(_num(p.get('stats', {}).get('current_gdp')) for p in planets.values()),
    }


def compute_empire_strength(state: Dict[str, Any]) -> float:
    """Compute a scalar representing total empire power."""
    components = compute_empire_components(state)
    return sum(
        components[name] * weight for name, weight in EMPIRE_COMPONENT_WEIGHTS.items()
    )


def compute_reward(
    prev_state: Dict[str, Any],
    curr_state: Dict[str, Any],
) -> float:
    """Compute reward as weighted component changes minus pollution once."""
    prev_components = compute_empire_components(prev_state)
    curr_components = compute_empire_components(curr_state)
    growth_reward = sum(
        (curr_components[name] - prev_components[name]) * weight
        for name, weight in EMPIRE_COMPONENT_WEIGHTS.items()
    )
    total_pollution = sum(
        _num(p.get('pollution')) for p in curr_state.get('planets', {}).values()
    )
    pollution_penalty = total_pollution * POLLUTION_PENALTY_PER_UNIT
    return growth_reward - pollution_penalty


def compute_termination(
    state: Dict[str, Any], controlled_player_id: Optional[int] = None
) -> bool:
    """Return whether the episode has terminated.

    Always terminates on the server's gameOver flag. When a controlled player id
    is supplied, also terminates if that player has been eliminated (no owned
    planets) even if the multi-player game continues.
    """
    if bool(state.get('gameOver', False)):
        return True
    if controlled_player_id is None:
        return False
    return not state.get('planets')
