import { describe, it, expect } from 'vitest';
import type { Ship, ShipDesign } from '@mooo/shared';
import type { AiGameState } from '../types.js';
import {
  getStarsById,
  getAdjacentStars,
  getOwnedStarIds,
  getUnownedPlanetsAt,
  getBuildQueueForStar,
  designExists,
  getShipsAtStar,
  getShipsAtPlanet,
  getTransitShips,
  getHomeworld,
  getHomeworldStarId,
  getReachableStarIds,
  getTotalPopulation,
  getTotalIndustry,
  getOwnedPlanetCount,
  getDetectionRange,
} from '../scoring.js';

function makeShip(
  locType: 'star' | 'planet' | 'transit',
  locId: number,
  overrides: Partial<Ship> = {}
): Ship {
  const base: ShipDesign = {
    id: 1,
    name: 'Test',
    hull_size: 'tiny',
    components: ['ftl_drive'],
    owner_id: 2,
  };
  return {
    id: 100,
    owner_id: 2,
    name: 'TestShip',
    design_id: 1,
    location_type: locType,
    location_id: locId,
    dest_star_id: null,
    transit_progress: 0,
    is_blockading: false,
    is_retreating: false,
    dispatched_this_turn: 0,
    design: base,
    ...overrides,
  } as Ship;
}

function buildState(overrides: Partial<AiGameState> & Record<string, any> = {}): AiGameState {
  return {
    turn: 5,
    player: {
      id: 2,
      name: 'AI',
      color: '#fff',
      species: 'Human',
      homeworld_name: 'Home',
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
      max_ship_range: 0.1,
      empire_focus: 'shipResources',
      can_redirect_ships: 0,
      can_intercept: 0,
      colonizable_env: ['terran'],
      terraform_level: 0,
      research_points: 0,
      colony_multiplier: 1,
      turn: 5,
      troop_attack: 1.0,
      troop_factor: 0.5,
      troop_regeneration: 0.1,
    },
    opponents: {},
    stars: [
      {
        id: 1,
        type: 'yellow',
        name: 'A',
        x: 0.1,
        y: 0.1,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
      {
        id: 2,
        type: 'blue',
        name: 'B',
        x: 0.15,
        y: 0.1,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
      {
        id: 3,
        type: 'red',
        name: 'C',
        x: 0.9,
        y: 0.9,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ],
    planets: {
      '1': {
        id: 1,
        star_id: 1,
        name: 'Home',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 10,
        owner_id: 2,
        industry: 50,
        population: 5,
        defense: 0,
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
        stats: {
          useable_industry: 50,
          max_industry: 50,
          current_gdp: 10,
          clean_eco_cost: 0,
          bonus: { industry: 0, research: 0, pop_growth: 0, gdp: 0 },
        },
      },
    },
    exploredPlanets: {},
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
        focus: 'industry',
        lockedCategories: '',
      },
      progress: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      currentLevels: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      maxLevels: { industry: 1, research: 1, defense: 1, planetology: 1, propulsion: 1 },
      researchedTechIds: [],
      researchedTechNames: [],
      visibleTechs: [],
      categoryTechs: { industry: [], research: [], defense: [], planetology: [], propulsion: [] },
      completedTechs: [],
    },
    shipDesigns: [],
    shipBuildQueues: {},
    hullSizes: [],
    shipComponents: [],
    planetSpecials: [],
    starTypes: [],
    ...overrides,
  } as AiGameState;
}

describe('getStarsById', () => {
  it('returns a map keyed by star id', () => {
    const state = buildState();
    const map = getStarsById(state);
    expect(map.size).toBe(3);
    expect(map.get(1)?.name).toBe('A');
    expect(map.get(3)?.name).toBe('C');
  });
});

describe('getAdjacentStars', () => {
  it('returns stars within range', () => {
    const star = {
      id: 1,
      type: 'yellow',
      name: 'A',
      x: 0.1,
      y: 0.1,
      system_focus: null,
      deployment_target_star_id: null,
      defend_only_owners: '',
    };
    const all = [
      star,
      {
        id: 2,
        type: 'blue',
        name: 'B',
        x: 0.12,
        y: 0.1,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
      {
        id: 3,
        type: 'red',
        name: 'C',
        x: 0.9,
        y: 0.9,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ];
    const adjacent = getAdjacentStars(star, all, 0.1);
    expect(adjacent.map((s) => s.id)).toEqual([2]);
  });

  it('excludes the source star itself', () => {
    const star = {
      id: 1,
      type: 'yellow',
      name: 'A',
      x: 0,
      y: 0,
      system_focus: null,
      deployment_target_star_id: null,
      defend_only_owners: '',
    };
    const all = [
      star,
      {
        id: 2,
        type: 'blue',
        name: 'B',
        x: 0.001,
        y: 0,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ];
    const adjacent = getAdjacentStars(star, all, 1);
    expect(adjacent.every((s) => s.id !== 1)).toBe(true);
  });

  it('returns empty when no stars in range', () => {
    const star = {
      id: 1,
      type: 'yellow',
      name: 'A',
      x: 0,
      y: 0,
      system_focus: null,
      deployment_target_star_id: null,
      defend_only_owners: '',
    };
    const all = [
      star,
      {
        id: 2,
        type: 'blue',
        name: 'B',
        x: 1,
        y: 1,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ];
    expect(getAdjacentStars(star, all, 0.001)).toEqual([]);
  });
});

describe('getOwnedStarIds', () => {
  it('returns star ids of owned planets', () => {
    const state = buildState();
    const ids = getOwnedStarIds(state);
    expect(ids.has(1)).toBe(true);
    expect(ids.size).toBe(1);
  });

  it('collects multiple star ids', () => {
    const state = buildState({
      planets: {
        '1': { ...buildState().planets['1'], star_id: 1, owner_id: 2 },
        '2': { ...buildState().planets['1'], id: 2, star_id: 2, owner_id: 2 },
      },
    });
    const ids = getOwnedStarIds(state);
    expect(ids.has(1)).toBe(true);
    expect(ids.has(2)).toBe(true);
  });

  it('excludes unowned planet star ids', () => {
    const state = buildState({
      planets: {
        '1': { ...buildState().planets['1'], star_id: 1, owner_id: 2 },
        '2': { ...buildState().planets['1'], id: 2, star_id: 2, owner_id: 99 },
      },
    });
    const ids = getOwnedStarIds(state);
    expect(ids.has(1)).toBe(true);
    expect(ids.has(2)).toBe(true);
  });
});

describe('getUnownedPlanetsAt', () => {
  it('returns unowned planets at a given star', () => {
    const unowned = {
      id: 10,
      star_id: 3,
      name: 'Wild',
      environment: 'desert',
      size: 'medium',
      special: 'none',
      max_pop: 8,
      owner_id: null,
      industry: 0,
      population: 0,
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
      stats: {
        useable_industry: 0,
        max_industry: 0,
        current_gdp: 0,
        clean_eco_cost: 0,
        bonus: { industry: 0, research: 0, pop_growth: 0, gdp: 0 },
      },
    };
    const state = buildState({
      exploredPlanets: { '10': unowned },
    });
    const result = getUnownedPlanetsAt(state, 3);
    expect(result['10'].id).toBe(10);
  });

  it('returns empty when no unowned planets at star', () => {
    const state = buildState();
    expect(Object.keys(getUnownedPlanetsAt(state, 3))).toEqual([]);
  });
});

describe('getBuildQueueForStar', () => {
  it('returns the queue for a star', () => {
    const state = buildState({
      shipBuildQueues: {
        '1': [
          {
            id: 1,
            design_id: 1,
            planet_id: 1,
            position: 0,
            production_points_invested: 0,
            is_trade_goods: 0,
            credits_allocated: 0,
            is_repeat: 0,
          },
        ],
      },
    });
    expect(getBuildQueueForStar(state, 1).length).toBe(1);
  });

  it('returns empty array for star with no queue', () => {
    const state = buildState();
    expect(getBuildQueueForStar(state, 1)).toEqual([]);
  });
});

describe('designExists', () => {
  it('returns true when design with matching name exists', () => {
    const state = buildState({
      shipDesigns: [
        { id: 1, name: 'Scout', hull_size: 'tiny', components: ['ftl_drive'], owner_id: 2 },
      ],
    });
    expect(designExists(state, 'Scout')).toBe(true);
  });

  it('returns false when no matching design', () => {
    const state = buildState();
    expect(designExists(state, 'Scout')).toBe(false);
  });
});

describe('getShipsAtStar', () => {
  it('returns ships at a given star', () => {
    const state = buildState({
      ships: [makeShip('star', 1, { id: 1 }), makeShip('star', 2, { id: 2 })],
    });
    expect(getShipsAtStar(state, 1).length).toBe(1);
    expect(getShipsAtStar(state, 2).length).toBe(1);
  });

  it('excludes ships at planets', () => {
    const state = buildState({
      ships: [makeShip('planet', 1, { id: 1 })],
    });
    expect(getShipsAtStar(state, 1).length).toBe(0);
  });
});

describe('getShipsAtPlanet', () => {
  it('returns ships at a given planet', () => {
    const state = buildState({
      ships: [makeShip('planet', 1, { id: 1 })],
    });
    expect(getShipsAtPlanet(state, 1).length).toBe(1);
  });

  it('excludes ships at stars', () => {
    const state = buildState({
      ships: [makeShip('star', 1, { id: 1 })],
    });
    expect(getShipsAtPlanet(state, 1).length).toBe(0);
  });
});

describe('getTransitShips', () => {
  it('returns only transit ships', () => {
    const state = buildState({
      ships: [makeShip('star', 1, { id: 1 }), makeShip('transit', 2, { id: 2 })],
    });
    expect(getTransitShips(state).length).toBe(1);
    expect(getTransitShips(state)[0].id).toBe(2);
  });

  it('returns empty when no transit ships', () => {
    expect(getTransitShips(buildState())).toEqual([]);
  });
});

describe('getHomeworld', () => {
  it('returns planet matching homeworld_name', () => {
    const state = buildState();
    const hw = getHomeworld(state);
    expect(hw).not.toBeNull();
    expect(hw!.name).toBe(state.player.homeworld_name);
  });

  it('returns null when homeworld not present', () => {
    const state = buildState({
      planets: { '1': { ...buildState().planets['1'], name: 'OtherWorld', owner_id: 2 } },
    });
    expect(getHomeworld(state)).toBeNull();
  });

  it('returns null when no owned planets', () => {
    const state = buildState({
      planets: { '1': { ...buildState().planets['1'], owner_id: 99 } },
    });
    expect(getHomeworld(state)).toBeNull();
  });
});

describe('getHomeworldStarId', () => {
  it('returns homeworld star ID', () => {
    const state = buildState();
    expect(getHomeworldStarId(state)).toBe(1);
  });

  it('returns null when no homeworld', () => {
    const state = buildState({
      planets: { '1': { ...buildState().planets['1'], owner_id: 99 } },
    });
    expect(getHomeworldStarId(state)).toBeNull();
  });
});

describe('getReachableStarIds', () => {
  it('includes owned stars', () => {
    const state = buildState();
    const reachable = getReachableStarIds(state);
    expect(reachable.has(1)).toBe(true);
  });

  it('includes stars within max_ship_range of owned stars', () => {
    const state = buildState();
    const reachable = getReachableStarIds(state);
    expect(reachable.has(2)).toBe(true);
    expect(reachable.has(3)).toBe(false);
  });
});

describe('getTotalPopulation', () => {
  it('sums population of owned planets', () => {
    const state = buildState({
      planets: {
        '1': { ...buildState().planets['1'], owner_id: 2, population: 5 },
        '2': { ...buildState().planets['1'], id: 2, owner_id: 2, population: 3 },
      },
    });
    expect(getTotalPopulation(state)).toBe(8);
  });

  it('excludes unowned planets', () => {
    const state = buildState({
      planets: {
        '1': { ...buildState().planets['1'], owner_id: 2, population: 5 },
        '2': { ...buildState().planets['1'], id: 2, owner_id: 99, population: 10 },
      },
    });
    expect(getTotalPopulation(state)).toBe(5);
  });

  it('returns 0 when no planets', () => {
    const state = buildState({ planets: {} });
    expect(getTotalPopulation(state)).toBe(0);
  });
});

describe('getTotalIndustry', () => {
  it('sums industry of owned planets', () => {
    const state = buildState({
      planets: {
        '1': { ...buildState().planets['1'], owner_id: 2, industry: 50 },
        '2': { ...buildState().planets['1'], id: 2, owner_id: 2, industry: 30 },
      },
    });
    expect(getTotalIndustry(state)).toBe(80);
  });

  it('returns 0 when no owned planets', () => {
    expect(getTotalIndustry(buildState({ planets: {} }))).toBe(0);
  });
});

describe('getOwnedPlanetCount', () => {
  it('counts planets by player', () => {
    const state = buildState({
      planets: {
        '1': { ...buildState().planets['1'], owner_id: 2 },
        '2': { ...buildState().planets['1'], id: 2, owner_id: 2 },
      },
    });
    expect(getOwnedPlanetCount(state)).toBe(2);
  });

  it('excludes planets owned by other players', () => {
    const state = buildState({
      planets: {
        '1': { ...buildState().planets['1'], owner_id: 99 },
      },
    });
    expect(getOwnedPlanetCount(state)).toBe(0);
  });
});

describe('getDetectionRange', () => {
  it('returns the player detection range', () => {
    const state = buildState();
    expect(getDetectionRange(state)).toBe(0.05);
  });

  it('reflects updated detection range', () => {
    const state = buildState({
      player: { ...buildState().player, detection_range: 0.15 },
    });
    expect(getDetectionRange(state)).toBe(0.15);
  });
});
