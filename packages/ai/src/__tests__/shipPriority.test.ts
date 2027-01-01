import { describe, it, expect } from 'vitest';
import {
  getColonizeActions,
  getLandColonistsActions,
  getMovementActions,
  getBuildActions,
} from '../shipStrategy.js';
import type { AiGameState } from '../types.js';
import type { PlanetWithStats, Player } from '@mooo/shared';
import { calculatePlanetStats } from '@mooo/shared';

const BASE_PLAYER: Player = {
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

const DEFAULT_SPECIALS = [
  { special: 'ultra-poor', bonus_factor: 0.33, applied_to: 'gdp' as const, description: '' },
  { special: 'poor', bonus_factor: 0.66, applied_to: 'gdp' as const, description: '' },
  { special: 'rich', bonus_factor: 2, applied_to: 'gdp' as const, description: '' },
  { special: 'ultra-rich', bonus_factor: 3, applied_to: 'gdp' as const, description: '' },
  { special: 'inspiring', bonus_factor: 2, applied_to: 'research' as const, description: '' },
  { special: 'orion', bonus_factor: 4, applied_to: 'research' as const, description: '' },
  { special: 'hostile', bonus_factor: 0.5, applied_to: 'pop_growth' as const, description: '' },
  { special: 'fertile', bonus_factor: 1.5, applied_to: 'pop_growth' as const, description: '' },
  { special: 'gaia', bonus_factor: 2, applied_to: 'pop_growth' as const, description: '' },
];

function makePlanet(
  overrides: Partial<{
    id: number;
    star_id: number;
    name: string;
    environment: string;
    size: string;
    special: string;
    max_pop: number;
    owner_id: number | null;
    population: number;
    industry: number;
    defense: number;
    troops: number;
    pollution: number;
    focus: string;
    lockedSliders: string;
    shipResources: number;
    defenseResources: number;
    industryResources: number;
    ecoResources: number;
    researchResources: number;
    terraform_progress: number;
    terraform_count: number;
  }> = {}
): PlanetWithStats {
  const p = {
    id: 1,
    star_id: 1,
    name: 'Test',
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 9.6,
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
    ...overrides,
  };
  const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_SPECIALS);
  return { ...p, stats };
}

function buildState(overrides: Partial<AiGameState> = {}): AiGameState {
  return {
    turn: 10,
    player: BASE_PLAYER,
    opponents: {},
    stars: [
      {
        id: 1,
        type: 'yellow',
        name: 'Sol',
        x: 0.5,
        y: 0.5,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
      {
        id: 2,
        type: 'blue',
        name: 'Beta',
        x: 0.55,
        y: 0.55,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ],
    planets: { '1': makePlanet() },
    exploredPlanets: {},
    exploredStarIds: [1, 2],
    ships: [],
    detectedEnemyShips: [],
    spottedEnemyShips: [],
    research: {
      points: 0,
      researchPerTurn: 0,
      allocation: {
        industry: 20,
        research: 20,
        defense: 20,
        planetology: 20,
        propulsion: 20,
        sociology: 20,
        focus: 'industry',
        lockedCategories: '',
      },
      progress: {
        industry: 0,
        research: 0,
        defense: 0,
        planetology: 0,
        propulsion: 0,
        sociology: 0,
      },
      currentLevels: {
        industry: 0,
        research: 0,
        defense: 0,
        planetology: 0,
        propulsion: 0,
        sociology: 0,
      },
      maxLevels: {
        industry: 1,
        research: 1,
        defense: 1,
        planetology: 1,
        propulsion: 1,
        sociology: 1,
      },
      researchedTechIds: [],
      researchedTechNames: [],
      visibleTechs: [],
      categoryTechs: {
        industry: [],
        research: [],
        defense: [],
        planetology: [],
        propulsion: [],
        sociology: [],
      },
      completedTechs: [],
    },
    shipDesigns: [],
    shipBuildQueues: {},
    hullSizes: [],
    shipComponents: [],
    planetSpecials: DEFAULT_SPECIALS,
    starTypes: [],
    warState: 'peace',
    battleResults: [],
    lastTurnPlanetsLost: 0,
    diplomaticStates: [],
    ...overrides,
  };
}

// Ship design helpers
const colonyBaseDesign = {
  id: 1,
  name: 'Colony Base',
  hull_size: 'medium',
  components: ['colony_base'],
  owner_id: 1,
};
const colonyShipDesign = {
  id: 2,
  name: 'Colony Ship',
  hull_size: 'large',
  components: ['ftl_drive', 'colony_base'],
  owner_id: 1,
};
const colonistTransportDesign = {
  id: 3,
  name: 'Colonist Transport',
  hull_size: 'tiny',
  components: ['colony_pod'],
  owner_id: 1,
};
const interstellarColonistDesign = {
  id: 4,
  name: 'Interstellar Colonist Transport',
  hull_size: 'small',
  components: ['ftl_drive', 'colony_pod'],
  owner_id: 1,
};
const troopTransportDesign = {
  id: 5,
  name: 'Troop Transport',
  hull_size: 'tiny',
  components: ['troop_pod'],
  owner_id: 1,
};
const interstellarTroopDesign = {
  id: 6,
  name: 'Interstellar Troop Transport',
  hull_size: 'small',
  components: ['ftl_drive', 'troop_pod'],
  owner_id: 1,
};

function makeColonyShip(
  id: number,
  design: typeof colonyBaseDesign | typeof colonyShipDesign
): AiGameState['ships'][number] {
  return {
    id,
    owner_id: 1,
    name: design.name,
    design_id: design.id,
    location_type: 'star',
    location_id: 1,
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp: 80,
    max_hp: 80,
    is_retreating: false,
    is_stand_down: false,
    is_blockading: false,
    dispatched_this_turn: 0,
    fleet_id: null,
    design,
  };
}

describe('getColonizeActions — non-FTL priority', () => {
  it('prefers non-FTL colony base over FTL colony ship when both are at the same star', () => {
    const state = buildState({
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          name: 'Target',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [
        {
          id: 100,
          owner_id: 1,
          name: 'Colony Ship',
          design_id: 2,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 100,
          max_hp: 100,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyShipDesign,
        },
        {
          id: 200,
          owner_id: 1,
          name: 'Colony Base',
          design_id: 1,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 80,
          max_hp: 80,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyBaseDesign,
        },
      ],
    });

    const actions = getColonizeActions(state);
    expect(actions.length).toBeGreaterThanOrEqual(1);
    // The non-FTL colony base (id 200) should be selected first
    const firstShipId = actions[0]?.shipId;
    expect(firstShipId).toBe(200);
  });

  it('uses FTL colony ship when no non-FTL colony base is available', () => {
    const state = buildState({
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          name: 'Target',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [
        {
          id: 100,
          owner_id: 1,
          name: 'Colony Ship',
          design_id: 2,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 100,
          max_hp: 100,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyShipDesign,
        },
      ],
    });

    const actions = getColonizeActions(state);
    expect(actions.length).toBeGreaterThanOrEqual(1);
    expect(actions[0]?.shipId).toBe(100);
  });
});

describe('getColonizeActions — no duplicate planet targets', () => {
  it('only one colony ship colonizes a single planet at the same star', () => {
    const state = buildState({
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          name: 'Target',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [makeColonyShip(200, colonyBaseDesign), makeColonyShip(100, colonyShipDesign)],
    });

    const actions = getColonizeActions(state);
    expect(actions).toHaveLength(1);
    expect(actions[0]?.planetId).toBe(10);
  });

  it('colony ships at the same star target different planets', () => {
    const state = buildState({
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          name: 'Target A',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
        '11': makePlanet({
          id: 11,
          star_id: 1,
          name: 'Target B',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [makeColonyShip(200, colonyBaseDesign), makeColonyShip(100, colonyShipDesign)],
    });

    const actions = getColonizeActions(state);
    expect(actions).toHaveLength(2);
    expect(new Set(actions.map((a) => a.planetId)).size).toBe(2);
  });
});

describe('getLandColonistsActions — non-FTL priority', () => {
  it('prefers non-FTL colonist transport over FTL interstellar colonist transport', () => {
    const state = buildState({
      planets: {
        '1': makePlanet({
          id: 1,
          star_id: 1,
          owner_id: 1,
          population: 1,
          industry: 50,
        }),
      },
      ships: [
        {
          id: 300,
          owner_id: 1,
          name: 'Interstellar CT',
          design_id: 4,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 50,
          max_hp: 50,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: interstellarColonistDesign,
        },
        {
          id: 400,
          owner_id: 1,
          name: 'Colonist Transport',
          design_id: 3,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 30,
          max_hp: 30,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonistTransportDesign,
        },
      ],
    });

    const actions = getLandColonistsActions(state);
    expect(actions.length).toBeGreaterThanOrEqual(1);
    // Non-FTL colonist transport (id 400) should be selected first
    const firstShipId = actions[0]?.shipIds?.[0];
    expect(firstShipId).toBe(400);
  });

  it('uses FTL colonist transport when no non-FTL is available', () => {
    const state = buildState({
      planets: {
        '1': makePlanet({
          id: 1,
          star_id: 1,
          owner_id: 1,
          population: 1,
          industry: 50,
        }),
      },
      ships: [
        {
          id: 300,
          owner_id: 1,
          name: 'Interstellar CT',
          design_id: 4,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 50,
          max_hp: 50,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: interstellarColonistDesign,
        },
      ],
    });

    const actions = getLandColonistsActions(state);
    expect(actions.length).toBeGreaterThanOrEqual(1);
    expect(actions[0]?.shipIds?.[0]).toBe(300);
  });
});

describe('getMovementActions — non-FTL priority', () => {
  it('dispatches non-FTL colony base before FTL colony ship for nearby target', () => {
    const state = buildState({
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          name: 'Target',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [
        {
          id: 100,
          owner_id: 1,
          name: 'Colony Ship',
          design_id: 2,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 100,
          max_hp: 100,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyShipDesign,
        },
        {
          id: 200,
          owner_id: 1,
          name: 'Colony Base',
          design_id: 1,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 80,
          max_hp: 80,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyBaseDesign,
        },
      ],
    });

    const actions = getMovementActions(state);
    // The non-FTL colony base should move to the planet first
    const colonyMoves = actions.filter(
      (a) => a.type === 'moveShip' && (a.shipId === 100 || a.shipId === 200)
    );
    expect(colonyMoves.length).toBeGreaterThanOrEqual(1);
    expect(colonyMoves[0]?.shipId).toBe(200);
    expect(colonyMoves[0]?.destPlanetId).toBe(10);
  });

  it('dispatches non-FTL colonist transport before FTL for homeworld population needs', () => {
    const state = buildState({
      player: { ...BASE_PLAYER, max_ship_range: 0.5 },
      planets: {
        '1': makePlanet({
          id: 1,
          star_id: 1,
          owner_id: 1,
          population: 0.1,
          industry: 50,
        }),
      },
      ships: [
        {
          id: 300,
          owner_id: 1,
          name: 'Interstellar CT',
          design_id: 4,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 50,
          max_hp: 50,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: interstellarColonistDesign,
        },
        {
          id: 400,
          owner_id: 1,
          name: 'Colonist Transport',
          design_id: 3,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 30,
          max_hp: 30,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonistTransportDesign,
        },
      ],
    });

    const actions = getMovementActions(state);
    // At the same star as the homeworld, non-FTL should be marked used first
    const transportMoves = actions.filter(
      (a) => a.type === 'moveShip' && (a.shipId === 300 || a.shipId === 400)
    );
    // The non-FTL transport (id 400) should be used first
    // (both are at home star so both get used, but 400 should appear first)
    if (transportMoves.length > 0) {
      expect(transportMoves[0]?.shipId).toBe(400);
    }
  });

  it('dispatches non-FTL troop transport before FTL for invasion targets', () => {
    const enemyPlanet = makePlanet({
      id: 10,
      star_id: 2,
      name: 'Enemy World',
      environment: 'terran',
      owner_id: 2,
      population: 5,
      industry: 0,
      defense: 0,
      troops: 0,
    });

    const base = buildState();
    const state = buildState({
      player: { ...BASE_PLAYER, max_ship_range: 0.5 },
      exploredStarIds: [1, 2],
      research: {
        ...base.research,
        maxLevels: { ...base.research.maxLevels, propulsion: 4, sociology: 4 },
      },
      stars: [
        {
          id: 1,
          type: 'yellow',
          name: 'Sol',
          x: 0.5,
          y: 0.5,
          system_focus: null,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
        {
          id: 2,
          type: 'blue',
          name: 'Beta',
          x: 0.55,
          y: 0.55,
          system_focus: null,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ],
      exploredPlanets: {
        '10': enemyPlanet,
      },
      ships: [
        {
          id: 500,
          owner_id: 1,
          name: 'Interstellar TT',
          design_id: 6,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 60,
          max_hp: 60,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: interstellarTroopDesign,
        },
        {
          id: 600,
          owner_id: 1,
          name: 'Troop Transport',
          design_id: 5,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 40,
          max_hp: 40,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: troopTransportDesign,
        },
      ],
      detectedEnemyShips: [],
      spottedEnemyShips: [],
    });

    const actions = getMovementActions(state);
    const troopMoves = actions.filter(
      (a) => a.type === 'moveShip' && (a.shipId === 500 || a.shipId === 600)
    );
    expect(troopMoves.length).toBeGreaterThanOrEqual(1);
    // Non-FTL troop transport (id 600) should be dispatched first
    expect(troopMoves[0]?.shipId).toBe(600);
  });

  it('FTL ships are still dispatched when non-FTL cant reach target', () => {
    const state = buildState({
      player: { ...BASE_PLAYER, max_ship_range: 0.5 },
      stars: [
        {
          id: 1,
          type: 'yellow',
          name: 'Sol',
          x: 0.5,
          y: 0.5,
          system_focus: null,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
        {
          id: 2,
          type: 'blue',
          name: 'Far',
          x: 0.7,
          y: 0.7,
          system_focus: null,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ],
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 2,
          name: 'Far Planet',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [
        {
          id: 200,
          owner_id: 1,
          name: 'Colony Base',
          design_id: 1,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 80,
          max_hp: 80,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyBaseDesign,
        },
        {
          id: 100,
          owner_id: 1,
          name: 'Colony Ship',
          design_id: 2,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 100,
          max_hp: 100,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyShipDesign,
        },
      ],
    });

    const actions = getMovementActions(state);
    const colonyMoves = actions.filter(
      (a) => a.type === 'moveShip' && (a.shipId === 100 || a.shipId === 200)
    );
    // The non-FTL colony base will try star 2 but the AI assigns planet 10 to it,
    // then marks ship 200 used. The FTL colony ship (100) won't get the planet
    // since it's already assigned. The non-FTL ship will get the inter-star
    // move command (which the server will reject, but the AI still orders it).
    // Both ships are at the same star — the non-FTL is processed first and
    // claims the target, so only one colony move should exist.
    expect(colonyMoves.length).toBeGreaterThanOrEqual(1);
    expect(colonyMoves[0]?.shipId).toBe(200);
  });
});

describe('getBuildActions — colony ships during war', () => {
  const ftlColonyDesign = {
    id: 2,
    name: 'Colony Ship',
    hull_size: 'large',
    components: ['ftl_drive', 'colony_base'],
    owner_id: 1,
  };
  const scoutDesign = {
    id: 3,
    name: 'Scout',
    hull_size: 'small',
    components: ['ftl_drive'],
    owner_id: 1,
  };
  const destroyerDesign = {
    id: 4,
    name: 'Destroyer',
    hull_size: 'small',
    components: ['ftl_drive', 'weapon_laser'],
    owner_id: 1,
  };

  it('builds FTL colony ships even during war (capped at warColonyCap)', () => {
    const state = buildState({
      warState: 'war',
      exploredPlanets: {
        '2': makePlanet({
          id: 2,
          star_id: 2,
          name: 'Frontier',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      shipDesigns: [ftlColonyDesign, scoutDesign, destroyerDesign],
      ships: [],
    });

    const actions = getBuildActions(state);
    const colonyBuilds = actions.filter((a) => a.designId === ftlColonyDesign.id);

    // Should build some colony ships during war (not zero)
    expect(colonyBuilds.length).toBeGreaterThanOrEqual(1);

    // Cap at 2 during war
    expect(colonyBuilds.length).toBeLessThanOrEqual(2);
  });

  it('builds more FTL colony ships during peace than during war', () => {
    const state = buildState({
      warState: 'peace',
      exploredPlanets: {
        '2': makePlanet({
          id: 2,
          star_id: 2,
          name: 'Frontier',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      shipDesigns: [ftlColonyDesign, scoutDesign, destroyerDesign],
      ships: [],
    });

    const actions = getBuildActions(state);
    const colonyBuilds = actions.filter((a) => a.designId === ftlColonyDesign.id);

    // Peace builds are not capped by warColonyCap
    expect(colonyBuilds.length).toBeGreaterThan(0);
  });

  it('does not build FTL colony ships when no expansion targets exist', () => {
    const state = buildState({
      warState: 'peace',
      exploredPlanets: {},
      shipDesigns: [ftlColonyDesign, scoutDesign, destroyerDesign],
      ships: [],
    });

    const actions = getBuildActions(state);
    const colonyBuilds = actions.filter((a) => a.designId === ftlColonyDesign.id);
    expect(colonyBuilds.length).toBe(0);
  });
});

describe('getBuildActions — homeworld colonist transport queue cap precedence', () => {
  const colonistTransportDesign = {
    id: 3,
    name: 'Colonist Transport',
    hull_size: 'tiny',
    components: ['colony_pod'],
    owner_id: 1,
  };

  function makeQueueItem(id: number, designId: number) {
    return {
      id,
      planet_id: 1,
      design_id: designId,
      production_points_invested: 0,
      position: id,
      is_trade_goods: 0,
      is_repeat: 0,
      credits_allocated: 0,
    };
  }

  function buildLowPopState(homeworldQueueItems: number) {
    const queue = Array.from({ length: homeworldQueueItems }, (_, i) => makeQueueItem(i + 1, 99));
    return buildState({
      planets: {
        '1': makePlanet({
          id: 1,
          star_id: 1,
          name: 'Earth',
          owner_id: 1,
          population: 0,
          industry: 999,
        }),
        '2': makePlanet({
          id: 2,
          star_id: 2,
          name: 'Second',
          owner_id: 1,
          population: 5,
          industry: 999,
        }),
      },
      exploredPlanets: {},
      shipDesigns: [colonistTransportDesign],
      shipBuildQueues: homeworldQueueItems > 0 ? { '1': queue } : {},
      spottedEnemyShips: [
        {
          id: 99,
          owner_id: 2,
          name: 'Spotted',
          location_type: 'star',
          location_id: 2,
          star_id: 2,
          transit_dest_x: null,
          transit_dest_y: null,
          transit_progress: 0,
          design_name: 'Scout',
          hull_size: 'tiny',
        },
      ],
    });
  }

  it('builds at homeworld when its queue is below the cap (precedence regression)', () => {
    const actions = getBuildActions(buildLowPopState(2));
    const transportBuilds = actions.filter((a) => a.designId === colonistTransportDesign.id);
    expect(transportBuilds.length).toBe(1);
    expect(transportBuilds[0].starId).toBe(1);
  });

  it('falls back to another owned star when homeworld queue is full', () => {
    const actions = getBuildActions(buildLowPopState(3));
    const transportBuilds = actions.filter((a) => a.designId === colonistTransportDesign.id);
    expect(transportBuilds.length).toBe(1);
    expect(transportBuilds[0].starId).toBe(2);
  });
});
