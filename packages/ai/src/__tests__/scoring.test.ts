import { describe, it, expect } from 'vitest';
import type { AiGameState } from '../types.js';
import {
  getStarsById,
  getOwnedStarIds,
  getBuildQueueForStar,
  designExists,
  getHomeworld,
  getHomeworldStarId,
  getReachableStarIds,
} from '../scoring.js';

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
      warp_field_disruptor: 0,
      deep_warp_bubble: 0,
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
    exploredStarIds: [1, 2, 3],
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
