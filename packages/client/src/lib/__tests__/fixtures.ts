/**
 * Focused client test fixture factories.
 *
 * Defaults are production-like values matching the schema seed where relevant
 * (medium terran planet population, generated environment factors). Any
 * arbitrary test-only baseline values are centralized here and overridable.
 */
import {
  calculateMaxPop,
  POPULATION_FACTORS,
  type DiplomaticState,
  type Fleet,
  type Planet,
  type PlanetWithStats,
  type Player,
  type PlayerPublic,
  type Ship,
  type ShipComponent,
  type ShipDesign,
  type Star,
} from '@mooo/shared';

const MEDIUM_PLANET_POPULATION = 8;
const TERRAN_POPULATION_FACTOR = POPULATION_FACTORS.terran ?? 1.2;

export const TEST_PLAYER: Player = {
  id: 1,
  name: 'P1',
  color: '#fff',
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
  empire_focus: 'balanced',
  can_redirect_ships: 0,
  can_intercept: 0,
  warp_field_disruptor: 0,
  deep_warp_bubble: 0,
  colony_multiplier: 1,
  terraform_level: 0,
  research_points: 0,
  turn: 0,
  status: 'active',
  surrender_chance: 0.2,
  xeno_friendliness: 1.0,
  credits_per_gdp: 0.2,
  credits: 0,
  aggression_factor: 1.0,
  war_threshold_pp: 1000,
  ai_difficulty: 'medium',
  colonizable_env: ['terran'],
};

export function makePlayer(overrides: Partial<Player> = {}): Player {
  return { ...TEST_PLAYER, ...overrides };
}

export const TEST_PLANET: Planet = {
  id: 1,
  star_id: 1,
  name: 'Planet 1',
  environment: 'terran',
  size: 'medium',
  special: 'none',
  max_pop: calculateMaxPop(MEDIUM_PLANET_POPULATION, TERRAN_POPULATION_FACTOR),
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

export function makePlanet(overrides: Partial<Planet> = {}): Planet {
  return { ...TEST_PLANET, ...overrides };
}

export function makePlanetWithStats(overrides: Partial<PlanetWithStats> = {}): PlanetWithStats {
  const { stats, ...planetOverrides } = overrides;
  return {
    ...makePlanet(planetOverrides),
    stats: stats ?? {
      useable_industry: 50,
      max_industry: 100,
      current_gdp: 500,
      clean_eco_cost: 10,
      bonus: { gdp: 0, research: 0, pop_growth: 0 },
    },
  };
}

export function makeStar(overrides: Partial<Star> = {}): Star {
  return {
    id: 1,
    x: 0.5,
    y: 0.5,
    name: 'Star 1',
    type: 'red_dwarf',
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
    design_id: 1,
    location_type: 'star',
    location_id: 1,
    is_retreating: false,
    is_stand_down: false,
    is_blockading: false,
    hp: 10,
    max_hp: 10,
    dispatched_this_turn: 0,
    fleet_id: null,
    name: 'Test Ship',
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    ...overrides,
  };
}

export function makeShipDesign(overrides: Partial<ShipDesign> = {}): ShipDesign {
  return {
    id: 1,
    name: 'Scout',
    hull_size: 'tiny',
    components: [],
    owner_id: 1,
    ...overrides,
  };
}

export function makeFleet(overrides: Partial<Fleet> = {}): Fleet {
  return {
    id: 1,
    owner_id: 1,
    name: 'Fleet 1',
    ...overrides,
  };
}

export function makeComponent(
  overrides: Partial<ShipComponent> & { name?: string } = {}
): ShipComponent {
  return {
    id: 1,
    name: 'weapon_laser',
    effects: {},
    production_cost: 10,
    slot_cost: 1,
    min_hull_size: null,
    tech_id: null,
    ...overrides,
  } as ShipComponent;
}

export function makeDiplomaticState(overrides: Partial<DiplomaticState> = {}): DiplomaticState {
  return {
    opponentId: 2,
    standing: 0,
    state: 'peace',
    techsShared: [],
    opponentTechIds: [],
    treaty: undefined,
    ...overrides,
  };
}

export function makeOpponent(overrides: Partial<PlayerPublic> = {}): PlayerPublic {
  return {
    id: 2,
    name: 'Romulan',
    color: '#ff0000',
    species: 'Romulan',
    ...overrides,
  };
}
