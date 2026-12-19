"""Reward function: compute turn-by-turn reward signal for the RL agent.

Reward is shaped to provide dense feedback, not just game-over signal.
Components:
  - Empire growth: population, industry, tech progress
  - Expansion: new planets colonized
  - Military: ship count and health
  - Penalties: pollution and critically polluted planets
"""

from typing import Dict, Any


def _num(value: Any, default: float = 0.0) -> float:
    if value is None:
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def compute_empire_strength(state: Dict[str, Any]) -> float:
    """Compute a scalar representing total empire power."""
    planets = state.get('planets', {})
    player = state.get('player', {})
    ships = state.get('ships', [])
    research = state.get('research', {})

    total_pop = sum(_num(p.get('population')) for p in planets.values())
    pop_score = total_pop * 1.0

    total_industry = sum(_num(p.get('industry')) for p in planets.values())
    ind_score = total_industry * 0.3

    total_defense = sum(_num(p.get('defense')) for p in planets.values())
    def_score = total_defense * 0.01

    planet_score = len(planets) * 5.0

    tech_count = len(research.get('researchedTechIds', []))
    tech_score = tech_count * 3.0

    rp_score = _num(player.get('research_points')) * 0.05
    total_ship_hp = sum(_num(s.get('hp')) for s in ships)
    ship_score = total_ship_hp * 0.1

    total_gdp = sum(
        _num(p.get('stats', {}).get('current_gdp'))
        for p in planets.values()
    )
    gdp_score = total_gdp * 0.05

    return pop_score + ind_score + def_score + planet_score + tech_score + rp_score + ship_score + gdp_score


def compute_reward(
    prev_state: Dict[str, Any],
    curr_state: Dict[str, Any],
) -> float:
    """Compute reward as the change in empire strength plus bonuses."""
    prev_strength = compute_empire_strength(prev_state)
    curr_strength = compute_empire_strength(curr_state)

    # Base reward: growth
    growth_reward = curr_strength - prev_strength

    # Expansion bonus: new planets
    prev_planets = set(prev_state.get('planets', {}).keys())
    curr_planets = set(curr_state.get('planets', {}).keys())
    new_planets = curr_planets - prev_planets
    expansion_reward = len(new_planets) * 10.0

    # Pollution penalty
    total_pollution = sum(
        _num(p.get('pollution')) for p in curr_state.get('planets', {}).values()
    )
    pollution_penalty = total_pollution * 0.1

    # Research completion bonus
    prev_techs = set(prev_state.get('research', {}).get('researchedTechIds', []))
    curr_techs = set(curr_state.get('research', {}).get('researchedTechIds', []))
    new_techs = curr_techs - prev_techs
    research_reward = len(new_techs) * 5.0

    # Critically polluted planet penalty
    critical_count = 0
    for p in curr_state.get('planets', {}).values():
        effective_max = _num(p.get('max_pop'), 1) - _num(p.get('pollution')) / 10
        if effective_max < 0.1:
            critical_count += 1
    critical_penalty = critical_count * 3.0

    return growth_reward + expansion_reward + research_reward - pollution_penalty - critical_penalty


def compute_termination(state: Dict[str, Any]) -> bool:
    """Check if the game is over because the player has no planets left."""
    planets = state.get('planets', {})
    return not planets
