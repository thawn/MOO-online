/**
 * Shared test fixtures for game logic tests.
 */
import type { Planet } from '../../types/planet.js';
import type { Player } from '../../types/player.js';
import type { PlanetSpecialBonus } from '../planetStats.js';

/** A baseline Human player matching the species row in database.sql */
export const BASE_PLAYER: Player = {
  id: 1,
  name: 'Player 1',
  color: '#d8e8f8',
  species: 'Human',
  homeworld_name: 'Earth',
  optimal_env: 'terran',
  gdp: 1,
  research: 1,
  research_per_capita: 1,
  research_chance: 0.1,
  industry_per_capita: 10,
  pop_growth: 0.07,
  waste: 1,
  additional_pop_cost: 200,
  industry_cost: 10,
  waste_cost: 0.5,
  defense_cost: 1000,
  troop_factor: 0.5,
  troop_attack: 1.0,
  troop_regeneration: 0.1,
  detection_range: 0.05,
  ship_detection_range: 0.01,
  ftl_speed: 0.01,
  max_ship_range: 0.1,
  empire_focus: 'shipResources',
  can_redirect_ships: 0,
  can_intercept: 0,
  warp_field_disruptor: 0,
  deep_warp_bubble: 0,
  colonizable_env: ['desert', 'steppe', 'arid', 'ocean', 'terran', 'gaia'],
  terraform_level: 0,
  research_points: 0,
  colony_multiplier: 1,
  turn: 0,
  status: 'active' as const,
  surrender_chance: 0.2,
  xeno_friendliness: 1.0,
  credits_per_gdp: 0.2,
  trade_revenue_base: 0.5,
  credits: 0,
  aggression_factor: 1.0,
  war_threshold_pp: 1000,
  ai_difficulty: 'human',
};

/** A medium terran planet with no special, no pollution, balanced sliders */
export const BASE_PLANET: Planet = {
  id: 1,
  star_id: 1,
  name: 'Earth',
  environment: 'terran',
  size: 'medium',
  special: 'none',
  max_pop: 9.6, // medium(8) * terran(1.2)
  owner_id: 1,
  industry: 50,
  population: 5,
  defense: 0,
  troops: 0,
  pollution: 0,
  focus: 'industryResources',
  lockedSliders: '',
  shipResources: 0,
  defenseResources: 0,
  industryResources: 100,
  ecoResources: 0,
  researchResources: 0,
  terraform_progress: 0,
  terraform_count: 0,
};

/** Helper: override any subset of BASE_PLANET fields */
export function planet(overrides: Partial<Planet> = {}): Planet {
  return { ...BASE_PLANET, ...overrides };
}

/** Helper: override any subset of BASE_PLAYER fields */
export function player(overrides: Partial<Player> = {}): Player {
  return { ...BASE_PLAYER, ...overrides };
}

export const DEFAULT_PLANET_SPECIALS: PlanetSpecialBonus[] = [
  { special: 'ultra-poor', bonus_factor: 0.33, applied_to: 'gdp', description: '' },
  { special: 'poor', bonus_factor: 0.66, applied_to: 'gdp', description: '' },
  { special: 'rich', bonus_factor: 2, applied_to: 'gdp', description: '' },
  { special: 'ultra-rich', bonus_factor: 3, applied_to: 'gdp', description: '' },
  { special: 'inspiring', bonus_factor: 2, applied_to: 'research', description: '' },
  { special: 'orion', bonus_factor: 4, applied_to: 'research', description: '' },
  { special: 'hostile', bonus_factor: 0.5, applied_to: 'pop_growth', description: '' },
  { special: 'fertile', bonus_factor: 1.5, applied_to: 'pop_growth', description: '' },
  { special: 'gaia', bonus_factor: 2, applied_to: 'pop_growth', description: '' },
];
