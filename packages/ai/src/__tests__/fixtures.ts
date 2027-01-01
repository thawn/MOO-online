/**
 * Focused AI test fixture factories.
 *
 * Planet size/environment defaults are derived from generated schema config
 * where practical. Species/player stats use a documented, production-like
 * baseline for heuristic scoring tests; individual tests override fields that
 * exercise specific mechanics.
 */
import {
  calculateMaxPop,
  calculatePlanetStats,
  POPULATION_FACTORS,
  type Planet,
  type PlanetSpecialBonus,
  type PlanetWithStats,
  type Player,
  type Ship,
  type Star,
} from '@mooo/shared';

const MEDIUM_PLANET_POPULATION = 8;
const TERRAN_POPULATION_FACTOR = POPULATION_FACTORS.terran ?? 1.2;

export const TEST_PLAYER: Player = {
  id: 1,
  name: 'AI Player',
  color: '#abcdef',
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
  detection_range: 0.05,
  ship_detection_range: 0.01,
  ftl_speed: 0.01,
  max_ship_range: 0.5,
  empire_focus: 'shipResources',
  can_redirect_ships: 0,
  can_intercept: 0,
  warp_field_disruptor: 0,
  deep_warp_bubble: 0,
  colonizable_env: ['desert', 'steppe', 'arid', 'ocean', 'terran', 'gaia'],
  terraform_level: 0,
  research_points: 0,
  colony_multiplier: 1,
  surrender_chance: 0,
  xeno_friendliness: 0,
  turn: 10,
  status: 'active',
  troop_attack: 1.0,
  troop_factor: 0.5,
  troop_regeneration: 0.1,
  credits: 0,
  credits_per_gdp: 0.5,
  trade_revenue_base: 0.5,
  aggression_factor: 1.0,
  war_threshold_pp: 1000,
  ai_difficulty: 'medium',
};

export function makePlayer(overrides: Partial<Player> = {}): Player {
  return { ...TEST_PLAYER, ...overrides };
}

export const TEST_PLANET: Planet = {
  id: 1,
  star_id: 1,
  name: 'Test',
  environment: 'terran',
  size: 'medium',
  special: 'none',
  max_pop: calculateMaxPop(MEDIUM_PLANET_POPULATION, TERRAN_POPULATION_FACTOR),
  owner_id: 1,
  population: 5,
  industry: 50,
  defense: 0,
  troops: 0,
  pollution: 0,
  focus: 'industryResources',
  lockedSliders: '',
  shipResources: 0,
  defenseResources: 0,
  industryResources: 50,
  ecoResources: 50,
  researchResources: 0,
  terraform_progress: 0,
  terraform_count: 0,
};

export function makePlanet(overrides: Partial<Planet> = {}): Planet {
  return { ...TEST_PLANET, ...overrides };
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

export function makePlanetWithStats(
  overrides: Partial<PlanetWithStats> = {},
  player: Player = TEST_PLAYER,
  specials: ReadonlyArray<PlanetSpecialBonus> = DEFAULT_PLANET_SPECIALS
): PlanetWithStats {
  const planet = { ...makePlanet(), ...overrides };
  return { ...planet, stats: calculatePlanetStats(planet, player, specials) };
}

export function makeStar(overrides: Partial<Star> = {}): Star {
  return {
    id: 1,
    type: 'yellow',
    name: 'Sol',
    x: 0.5,
    y: 0.5,
    system_focus: null,
    deployment_target_star_id: null,
    defend_only_owners: '',
    ...overrides,
  };
}

export function makeShip(overrides: Partial<Ship> = {}): Ship {
  return {
    id: 1,
    owner_id: 1,
    name: 'Test Ship',
    location_type: 'star',
    location_id: 1,
    dest_star_id: null,
    origin_x: 0,
    origin_y: 0,
    transit_progress: 0,
    dispatched_this_turn: 0,
    hp: 10,
    max_hp: 10,
    fleet_id: null,
    is_retreating: false,
    is_stand_down: false,
    is_blockading: false,
    design_id: 0,
    ...overrides,
  };
}
