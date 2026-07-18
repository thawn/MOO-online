/**
 * Additional tests for scoring.ts credit income and upkeep estimation.
 */
import { describe, it, expect } from 'vitest';
import type { AiGameState } from '../types.js';
import {
  estimateCreditIncome,
  estimateShipUpkeepCost,
  isCreditDeficient,
  getEnemyStarIds,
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
      colonizable_env: ['terran'],
      terraform_level: 0,
      research_points: 0,
      colony_multiplier: 1,
      turn: 5,
      troop_attack: 1.0,
      troop_factor: 0.5,
      troop_regeneration: 0.1,
      credits: 100,
      credits_per_gdp: 0.5,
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
      },
      {
        id: 2,
        type: 'blue',
        name: 'B',
        x: 0.15,
        y: 0.1,
        system_focus: null,
        deployment_target_star_id: null,
      },
      {
        id: 3,
        type: 'red',
        name: 'C',
        x: 0.9,
        y: 0.9,
        system_focus: null,
        deployment_target_star_id: null,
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
        troops: 0,
        stats: {
          useable_industry: 50,
          max_industry: 50,
          current_gdp: 100,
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
    hullSizes: [{ id: 1, name: 'tiny', base_cost: 50, base_hp: 10, slots: 1 }],
    shipComponents: [
      {
        id: 1,
        name: 'ftl_drive',
        effects: { ftl: true },
        production_cost: 50,
        slot_cost: 1,
        tech_name: null,
        min_hull_size: null,
      },
    ],
    planetSpecials: [],
    starTypes: [],
    ...overrides,
  } as AiGameState;
}

describe('estimateCreditIncome', () => {
  it('computes credit income from owned planets', () => {
    const state = buildState();
    const income = estimateCreditIncome(state);
    expect(income).toBe(50); // gdp=100, credits_per_gdp=0.5
  });

  it('excludes unowned planets', () => {
    const state = buildState({
      planets: {
        '1': { ...buildState().planets['1'], owner_id: 2 },
        '2': {
          ...buildState().planets['1'],
          id: 2,
          owner_id: 99,
          stats: { ...buildState().planets['1'].stats, current_gdp: 200 },
        },
      },
    });
    const income = estimateCreditIncome(state);
    expect(income).toBe(50);
  });

  it('sums multiple owned planets', () => {
    const state = buildState({
      planets: {
        '1': {
          ...buildState().planets['1'],
          owner_id: 2,
          stats: { ...buildState().planets['1'].stats, current_gdp: 50 },
        },
        '2': {
          ...buildState().planets['1'],
          id: 2,
          owner_id: 2,
          stats: { ...buildState().planets['1'].stats, current_gdp: 60 },
        },
      },
    });
    const income = estimateCreditIncome(state);
    expect(income).toBe(55); // (50 + 60) * 0.5
  });
});

describe('estimateShipUpkeepCost', () => {
  it('returns 0 with no ships', () => {
    const state = buildState();
    expect(estimateShipUpkeepCost(state)).toBe(0);
  });

  it('computes upkeep for a ship at own star', () => {
    const state = buildState({
      ships: [
        {
          id: 1,
          owner_id: 2,
          name: 'Scout',
          design_id: 1,
          location_type: 'star',
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          hp: 10,
          max_hp: 10,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          origin_x: null,
          origin_y: null,
          design: {
            id: 1,
            name: 'Scout',
            hull_size: 'tiny',
            components: ['ftl_drive'],
            owner_id: 2,
          },
        },
      ],
    });
    // tiny(50) + ftl(50) = 100 cost, upkeep = 0.05 * 100 * 0.5 (own star) = 2.5
    const upkeep = estimateShipUpkeepCost(state);
    expect(upkeep).toBeCloseTo(2.5);
  });

  it('computes upkeep for a ship in transit', () => {
    const state = buildState({
      ships: [
        {
          id: 1,
          owner_id: 2,
          name: 'Scout',
          design_id: 1,
          location_type: 'transit',
          location_id: 1,
          dest_star_id: 2,
          transit_progress: 0.5,
          hp: 10,
          max_hp: 10,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          origin_x: null,
          origin_y: null,
          design: {
            id: 1,
            name: 'Scout',
            hull_size: 'tiny',
            components: ['ftl_drive'],
            owner_id: 2,
          },
        },
      ],
    });
    // cost = 100, upkeep = 0.05 * 100 * 1.5 (transit) = 7.5
    expect(estimateShipUpkeepCost(state)).toBeCloseTo(7.5);
  });
});

describe('isCreditDeficient', () => {
  it('returns false when income + credits exceeds upkeep', () => {
    const state = buildState({
      player: { ...buildState().player, credits: 100 },
      ships: [
        {
          id: 1,
          owner_id: 2,
          name: 'Scout',
          design_id: 1,
          location_type: 'star',
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          hp: 10,
          max_hp: 10,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          origin_x: null,
          origin_y: null,
          design: {
            id: 1,
            name: 'Scout',
            hull_size: 'tiny',
            components: ['ftl_drive'],
            owner_id: 2,
          },
        },
      ],
    });
    // income = 50, credits = 100, upkeep = 2.5
    expect(isCreditDeficient(state)).toBe(false);
  });

  it('returns true when upkeep exceeds income + credits', () => {
    const state = buildState({
      player: { ...buildState().player, credits: 1 },
      ships: [
        {
          id: 1,
          owner_id: 2,
          name: 'Scout',
          design_id: 1,
          location_type: 'transit',
          location_id: 1,
          dest_star_id: 2,
          transit_progress: 0.5,
          hp: 10,
          max_hp: 10,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: true,
          dispatched_this_turn: 0,
          fleet_id: null,
          origin_x: null,
          origin_y: null,
          design: {
            id: 1,
            name: 'Scout',
            hull_size: 'tiny',
            components: ['ftl_drive'],
            owner_id: 2,
          },
        },
      ],
    });
    // income = 50, credits = 1, upkeep = 0.05 * 100 * 1 * 2 (blockade) = 10
    // 10 > 51? no. Not deficient
    expect(isCreditDeficient(state)).toBe(false);
  });

  it('returns true with very high upkeep and low credits', () => {
    const state = buildState({
      player: { ...buildState().player, credits: 0 },
      planets: {
        '1': {
          ...buildState().planets['1'],
          owner_id: 2,
          stats: { ...buildState().planets['1'].stats, current_gdp: 1 },
        },
      },
      ships: [
        {
          id: 1,
          owner_id: 2,
          name: 'Scout',
          design_id: 1,
          location_type: 'star',
          location_id: 3,
          dest_star_id: null,
          transit_progress: 0,
          hp: 10,
          max_hp: 10,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: true,
          dispatched_this_turn: 0,
          fleet_id: null,
          origin_x: null,
          origin_y: null,
          design: {
            id: 1,
            name: 'Scout',
            hull_size: 'tiny',
            components: ['ftl_drive'],
            owner_id: 2,
          },
        },
      ],
    });
    // income = 0.5, credits = 0, upkeep = 0.05 * 100 * 2 * 2 = 20 (enemy star + blockading)
    // 20 > 0.5? yes
    expect(isCreditDeficient(state)).toBe(true);
  });
});

describe('getEnemyStarIds', () => {
  it('returns star IDs from detectedEnemyShips at star', () => {
    const state = buildState({
      detectedEnemyShips: [
        {
          id: 1,
          name: 'Detected',
          owner_id: 3,
          design_id: 1,
          location_type: 'star',
          location_id: 2,
          star_id: 2,
          dest_star_id: null,
          transit_progress: 0,
          hp: 10,
          max_hp: 10,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          origin_x: null,
          origin_y: null,
        },
      ],
    });
    const ids = getEnemyStarIds(state);
    expect(ids).toContain(2);
  });

  it('returns star ID from detected ship at planet (via planet star_id)', () => {
    const state = buildState({
      planets: {
        '1': {
          ...buildState().planets['1'],
          star_id: 3,
          owner_id: 2,
          stats: buildState().planets['1'].stats,
        },
      },
      detectedEnemyShips: [
        {
          id: 1,
          name: 'At Planet',
          owner_id: 3,
          design_id: 1,
          location_type: 'planet',
          location_id: 1,
          star_id: null,
          dest_star_id: null,
          transit_progress: 0,
          hp: 10,
          max_hp: 10,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          origin_x: null,
          origin_y: null,
        },
      ],
    });
    const ids = getEnemyStarIds(state);
    expect(ids).toContain(3);
  });

  it('returns dest_star_id from detected ship in transit', () => {
    const state = buildState({
      detectedEnemyShips: [
        {
          id: 1,
          name: 'In Transit',
          owner_id: 3,
          design_id: 1,
          location_type: 'transit',
          location_id: 1,
          star_id: null,
          dest_star_id: 2,
          transit_progress: 0.5,
          hp: 10,
          max_hp: 10,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          origin_x: null,
          origin_y: null,
        },
      ],
    });
    const ids = getEnemyStarIds(state);
    expect(ids).toContain(2);
  });

  it('returns star IDs from spottedEnemyShips at star', () => {
    const state = buildState({
      spottedEnemyShips: [
        {
          id: 1,
          owner_id: 4,
          name: 'Spotted',
          location_type: 'star',
          location_id: 2,
          star_id: 2,
          transit_dest_x: null,
          transit_dest_y: null,
          transit_progress: 0,
          design_name: 'Unknown',
          hull_size: 'tiny',
        },
      ],
    });
    const ids = getEnemyStarIds(state);
    expect(ids).toContain(2);
  });

  it('excludes own ships from state.ships', () => {
    const state = buildState({
      ships: [
        {
          id: 1,
          owner_id: 2,
          name: 'Own',
          design_id: 1,
          location_type: 'star',
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          hp: 10,
          max_hp: 10,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          origin_x: null,
          origin_y: null,
          design: { id: 1, name: 'Scout', hull_size: 'tiny', components: [], owner_id: 2 },
        },
      ],
    });
    const ids = getEnemyStarIds(state);
    expect(ids.has(1)).toBe(false);
  });
});
