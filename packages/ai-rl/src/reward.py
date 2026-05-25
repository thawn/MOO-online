"""Reward function: compute turn-by-turn reward signal for the RL agent.

Reward is shaped to provide dense feedback, not just game-over signal.
Components:
  - Empire growth: population, industry, tech progress
  - Expansion: new planets colonized
  - Military: ship count and health
  - Relative: normalized against total opponent strength
"""

from typing import Dict, Any, Optional


def compute_empire_strength(state: Dict[str, Any]) -> float:
    """Compute a scalar representing total empire power."""
    planets = state.get('planets', {})
    player = state.get('player', {})
    ships = state.get('ships', [])
    research = state.get('research', {})

    # Population weight
    total_pop = sum(p.get('population', 0) for p in planets.values())
    pop_score = total_pop * 1.0

    # Industry weight
    total_industry = sum(p.get('industry', 0) for p in planets.values())
    ind_score = total_industry * 0.3

    # Defense weight
    total_defense = sum(p.get('defense', 0) for p in planets.values())
    def_score = total_defense * 0.01

    # Planet count
    planet_count = len(planets)
    planet_score = planet_count * 5.0

    # Tech progress
    tech_count = len(research.get('researchedTechIds', []))
    tech_score = tech_count * 3.0

    # Research points banked
    rp = player.get('research_points', 0)
    rp_score = rp * 0.05

    # Ship strength
    total_ship_hp = sum(s.get('hp', 0) for s in ships)
    ship_score = total_ship_hp * 0.1

    # GDP-weighted: planets producing more is better
    total_gdp = sum(
        p.get('stats', {}).get('current_gdp', 0)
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
        p.get('pollution', 0) for p in curr_state.get('planets', {}).values()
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
        effective_max = p.get('max_pop', 1) - p.get('pollution', 0) / 10
        if effective_max < 0.1:
            critical_count += 1
    critical_penalty = critical_count * 3.0

    return growth_reward + expansion_reward + research_reward - pollution_penalty - critical_penalty


def compute_termination(state: Dict[str, Any]) -> bool:
    """Check if the game is over (no planets left or too many turns)."""
    from .config import TRUNCATION_TURNS

    planets = state.get('planets', {})
    turn = state.get('turn', 0)
    if not planets or turn >= TRUNCATION_TURNS:
        return True
    return False
