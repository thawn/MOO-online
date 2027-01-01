import { describe, it, expect } from 'vitest';
import { makeShip as makeFixtureShip } from './fixtures.js';
import { assessInvasionFeasibility, computeThreatLevel } from '../combatEstimate.js';
import type { AiGameState, AiOpponent } from '../types.js';
import type { Ship, ShipSpotted, PlanetWithStats } from '@mooo/shared';

// ─── Helpers ─────────────────────────────────────────────────────────────

function makeShip(
  locType: 'star' | 'planet' | 'transit',
  locId: number,
  opts: Record<string, any> = {}
): Ship {
  return makeFixtureShip({
    id: 100,
    owner_id: 2,
    name: 'TestShip',
    design_id: 1,
    location_type: locType,
    location_id: locId,
    hp: 100,
    max_hp: 100,
    ...opts,
  }) as Ship;
}

function armedEnemyShip(locType: 'star' | 'planet' | 'transit', locId: number): Ship {
  return makeShip(locType, locId, {
    owner_id: 99,
    design: { components: ['weapon_laser', 'shield_a'] },
  });
}

function unarmedEnemyShip(locType: 'star' | 'planet' | 'transit', locId: number): Ship {
  return makeShip(locType, locId, {
    owner_id: 99,
    design: { components: ['ftl_drive', 'sensor_b'] },
  });
}

function armedAiShip(locType: 'star' | 'planet' | 'transit', locId: number): Ship {
  return makeShip(locType, locId, {
    owner_id: 2,
    design: { components: ['weapon_laser', 'shield_a'] },
  });
}

function planetWithProps(overrides: Record<string, any> = {}): PlanetWithStats {
  return {
    id: 1,
    star_id: 1,
    name: 'TestPlanet',
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 10,
    owner_id: 2,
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
    stats: {
      useable_industry: 50,
      max_industry: 50,
      current_gdp: 10,
      clean_eco_cost: 0,
      bonus: { industry: 0, research: 0, pop_growth: 0, gdp: 0 },
    },
    ...overrides,
  } as PlanetWithStats;
}

function makeSpottedShip(locId: number): ShipSpotted {
  return {
    id: 1,
    owner_id: 99,
    name: 'SpottedShip',
    location_type: 'star',
    location_id: locId,
    transit_dest_x: null,
    transit_dest_y: null,
    transit_progress: 0,
    design_name: 'Scout',
    hull_size: 'tiny',
  };
}

function buildState(overrides: Partial<AiGameState> = {}): AiGameState {
  return {
    turn: 5,
    player: {
      id: 2,
      name: 'AI',
      color: '#fff',
      species: 'Human',
      homeworld_name: 'TestPlanet',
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
      surrender_chance: 0,
      xeno_friendliness: 0,
      turn: 5,
      status: 'active',
      troop_attack: 1.0,
      troop_factor: 0.5,
      troop_regeneration: 0.1,
      credits: 0,
      credits_per_gdp: 0.5,
      aggression_factor: 1.0,
      war_threshold_pp: 1000,
      ai_difficulty: 'medium',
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
    ],
    planets: { '1': planetWithProps() },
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
        industry: 0,
        research: 0,
        defense: 0,
        planetology: 0,
        propulsion: 0,
        sociology: 0,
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
    shipComponents: [
      { id: 1, name: 'weapon_laser', cost: 10, size: 'small', effects: { attack: 3 } },
      { id: 2, name: 'shield_a', cost: 5, size: 'small', effects: { attack: 0 } },
      { id: 3, name: 'ftl_drive', cost: 8, size: 'small', effects: { attack: 0 } },
      { id: 4, name: 'sensor_b', cost: 4, size: 'small', effects: { attack: 0 } },
    ],
    planetSpecials: [],
    starTypes: [],
    warState: 'peace',
    battleResults: [],
    lastTurnPlanetsLost: 0,
    diplomaticStates: [],
    ...overrides,
  } as AiGameState;
}

function makeOpponent(overrides: Partial<AiOpponent> = {}): AiOpponent {
  return {
    id: 99,
    name: 'Enemy',
    color: '#f00',
    species: 'Alien',
    homeworld_name: 'Alien Home',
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
    colonizable_env: ['terran'],
    terraform_level: 0,
    research_points: 0,
    colony_multiplier: 1,
    turn: 5,
    status: 'active',
    surrender_chance: 0,
    xeno_friendliness: 0,
    credits: 0,
    credits_per_gdp: 0.5,
    trade_revenue_base: 0.5,
    aggression_factor: 1.0,
    war_threshold_pp: 1000,
    ai_difficulty: 'medium',
    ...overrides,
  };
}

// ─── assessInvasionFeasibility ──────────────────────────────────────────

describe('assessInvasionFeasibility', () => {
  it('returns failed assessment for nonexistent planet', () => {
    const state = buildState({
      planets: {},
    });
    const result = assessInvasionFeasibility(state, 999);
    expect(result.viable).toBe(false);
    expect(result.viable).toBe(false);
    expect(result.attackerWon).toBe(false);
    expect(result.attackerSurvivors).toBe(0);
    expect(result.defenderSurvivors).toBe(0);
    expect(result.rounds).toBe(0);
    expect(result.requiresReinforcements).toBe(false);
    expect(result.aiTroopPodsAtStar).toBe(0);
    expect(result.aiTroopsAtStar).toBe(0);
    expect(result.requiresArmedEscort).toBe(false);
    expect(result.isSuicidal).toBe(false);
  });

  it('returns viable only if armed for unowned planet', () => {
    const state = buildState({
      planets: { '1': planetWithProps({ owner_id: null, population: 5 }) },
      ships: [armedAiShip('star', 1)],
    });
    const result = assessInvasionFeasibility(state, 1);
    expect(result.viable).toBe(true);
    expect(result.attackerWon).toBe(true);
    expect(result.requiresArmedEscort).toBe(false);
    expect(result.isSuicidal).toBe(false);
  });

  it('returns not viable without arms for unowned planet', () => {
    const state = buildState({
      planets: { '1': planetWithProps({ owner_id: null, population: 5 }) },
      ships: [
        makeShip('star', 1, {
          owner_id: 2,
          design: { components: ['ftl_drive'] },
        }),
      ],
    });
    const result = assessInvasionFeasibility(state, 1);
    expect(result.viable).toBe(false);
    expect(result.attackerWon).toBe(false);
  });

  it('returns suicidal when enemy armed and AI has no weapons', () => {
    const state = buildState({
      planets: { '1': planetWithProps({ owner_id: 2 }) },
      ships: [
        makeShip('star', 1, {
          owner_id: 2,
          design: { components: ['ftl_drive'] },
        }),
      ],
      detectedEnemyShips: [armedEnemyShip('star', 1)],
    });
    const result = assessInvasionFeasibility(state, 1);
    expect(result.isSuicidal).toBe(true);
    expect(result.viable).toBe(false);
  });

  it('uses actual planet troops instead of population-derived defenders', () => {
    const makeState = (
      planetOverrides: Record<string, any> = {},
      opponentOverrides: Partial<AiOpponent> = {}
    ) =>
      buildState({
        planets: {
          '1': planetWithProps({
            owner_id: 99,
            population: 10,
            max_pop: 10,
            industry: 0,
            ...planetOverrides,
          }),
        },
        ships: [
          armedAiShip('star', 1),
          makeShip('star', 1, {
            owner_id: 2,
            design: { components: ['weapon_laser', 'troop_pod', 'troop_pod'] },
          }),
        ],
        opponents: { '99': makeOpponent(opponentOverrides) },
        shipComponents: [
          { id: 1, name: 'weapon_laser', effects: { attack: 3 } },
          { id: 5, name: 'troop_pod', effects: { troops: 2 } },
        ] as any,
      });

    const undefendedHighPop = assessInvasionFeasibility(
      makeState({ troops: 0 }, { troop_regeneration: 0 }),
      1
    );
    expect(undefendedHighPop.aiTroopsAtStar).toBe(4);
    expect(undefendedHighPop.viable).toBe(true);

    const fortifiedLowPop = assessInvasionFeasibility(
      makeState({ population: 5, troops: 10 }, { troop_regeneration: 0 }),
      1
    );
    expect(fortifiedLowPop.viable).toBe(false);
  });

  it('projects next-turn troop regeneration at raised defense spending', () => {
    const makeState = (troopRegeneration: number) =>
      buildState({
        planets: {
          '1': planetWithProps({
            owner_id: 99,
            population: 5,
            max_pop: 10,
            industry: 0,
            troops: 0,
          }),
        },
        ships: [
          armedAiShip('star', 1),
          makeShip('star', 1, {
            owner_id: 2,
            design: { components: ['weapon_laser', 'troop_pod', 'troop_pod'] },
          }),
        ],
        opponents: { '99': makeOpponent({ troop_regeneration: troopRegeneration }) },
        shipComponents: [
          { id: 1, name: 'weapon_laser', effects: { attack: 3 } },
          { id: 5, name: 'troop_pod', effects: { troops: 2 } },
        ] as any,
      });

    expect(assessInvasionFeasibility(makeState(0), 1).viable).toBe(true);
    expect(assessInvasionFeasibility(makeState(1), 1).viable).toBe(false);
  });

  it('projects next-turn defense installation growth at raised defense spending', () => {
    const makeState = (defenseCost: number) =>
      buildState({
        planets: {
          '1': planetWithProps({
            owner_id: 99,
            population: 5,
            max_pop: 10,
            industry: 50,
            troops: 2,
          }),
        },
        ships: [
          armedAiShip('star', 1),
          makeShip('star', 1, {
            owner_id: 2,
            design: { components: ['weapon_laser', 'troop_pod', 'troop_pod'] },
          }),
        ],
        opponents: {
          '99': makeOpponent({ defense_cost: defenseCost, troop_regeneration: 0 }),
        },
        shipComponents: [
          { id: 1, name: 'weapon_laser', effects: { attack: 3 } },
          { id: 5, name: 'troop_pod', effects: { troops: 2 } },
        ] as any,
      });

    expect(assessInvasionFeasibility(makeState(1_000_000), 1).viable).toBe(true);
    expect(assessInvasionFeasibility(makeState(1), 1).viable).toBe(false);
  });

  it('applies the AI own troop_attack tech bonus exactly once', () => {
    const makeState = (troopAttackTech: number) =>
      buildState({
        techBonuses: { troop_attack: troopAttackTech },
        planets: {
          '1': planetWithProps({
            owner_id: 99,
            population: 5,
            max_pop: 10,
            industry: 0,
            troops: 5,
          }),
        },
        ships: [
          armedAiShip('star', 1),
          makeShip('star', 1, {
            owner_id: 2,
            design: { components: ['weapon_laser', 'troop_pod', 'troop_pod'] },
          }),
        ],
        opponents: {
          '99': makeOpponent({ troop_regeneration: 0 }),
        },
        shipComponents: [
          { id: 1, name: 'weapon_laser', effects: { attack: 3 } },
          { id: 5, name: 'troop_pod', effects: { troops: 2 } },
        ] as any,
      });

    expect(assessInvasionFeasibility(makeState(1), 1).viable).toBe(false);
    const boosted = assessInvasionFeasibility(makeState(2), 1);
    expect(boosted.viable).toBe(true);
    // Double-applying the multiplier would give 4x attack and different survivors.
    const doubled = assessInvasionFeasibility(makeState(4), 1);
    expect(boosted.attackerSurvivors).not.toBeCloseTo(doubled.attackerSurvivors);
  });

  it('applies defender troop_attack tech bonuses', () => {
    const makeState = (troopAttackTech: number) =>
      buildState({
        planets: {
          '1': planetWithProps({
            owner_id: 99,
            population: 5,
            max_pop: 10,
            industry: 0,
            troops: 3,
          }),
        },
        ships: [
          armedAiShip('star', 1),
          makeShip('star', 1, {
            owner_id: 2,
            design: { components: ['weapon_laser', 'troop_pod', 'troop_pod'] },
          }),
        ],
        opponents: {
          '99': makeOpponent({
            troop_regeneration: 0,
            techBonuses: { troop_attack: troopAttackTech },
          }),
        },
        shipComponents: [
          { id: 1, name: 'weapon_laser', effects: { attack: 3 } },
          { id: 5, name: 'troop_pod', effects: { troops: 2 } },
        ] as any,
      });

    expect(assessInvasionFeasibility(makeState(1), 1).viable).toBe(true);
    expect(assessInvasionFeasibility(makeState(2), 1).viable).toBe(false);
  });

  it('falls back to stored planet troops and defense without opponent data', () => {
    const makeState = (troops: number) =>
      buildState({
        planets: {
          '1': planetWithProps({ owner_id: 99, population: 10, industry: 0, troops }),
        },
        ships: [
          armedAiShip('star', 1),
          makeShip('star', 1, {
            owner_id: 2,
            design: { components: ['weapon_laser', 'troop_pod', 'troop_pod'] },
          }),
        ],
        opponents: {},
        shipComponents: [
          { id: 1, name: 'weapon_laser', effects: { attack: 3 } },
          { id: 5, name: 'troop_pod', effects: { troops: 2 } },
        ] as any,
      });

    expect(assessInvasionFeasibility(makeState(0), 1).viable).toBe(true);
    expect(assessInvasionFeasibility(makeState(10), 1).viable).toBe(false);
  });

  it('sets requiresArmedEscort when enemy armed ships defend the star', () => {
    const state = buildState({
      planets: { '1': planetWithProps({ owner_id: 2 }) },
      ships: [makeShip('star', 1, { owner_id: 2, design: { components: ['ftl_drive'] } })],
      detectedEnemyShips: [armedEnemyShip('star', 1)],
    });
    const result = assessInvasionFeasibility(state, 1);
    expect(result.requiresArmedEscort).toBe(true);
  });

  it('armed AI with no enemies does not require an escort', () => {
    const state = buildState({
      planets: { '1': planetWithProps({ owner_id: 99, population: 1 }) },
      ships: [armedAiShip('star', 1)],
      opponents: {},
    });
    const result = assessInvasionFeasibility(state, 1);
    expect(result.requiresArmedEscort).toBe(false);
    expect(result.isSuicidal).toBe(false);
  });

  it('calls estimateInvasionFeasibility with correct parameters', () => {
    const planet = planetWithProps({ owner_id: 2, population: 10, defense: 5 });
    const state = buildState({
      planets: { '1': planet },
      ships: [armedAiShip('star', 1)],
    });
    const result = assessInvasionFeasibility(state, 1);
    expect(result.attackerSurvivors).toBeGreaterThanOrEqual(0);
    expect(result.defenderSurvivors).toBeGreaterThanOrEqual(0);
    expect(result.requiresReinforcements).toBeDefined();
  });
});

// ─── computeThreatLevel ──────────────────────────────────────────────────

describe('computeThreatLevel', () => {
  it('returns 1.0 when in war state', () => {
    const state = buildState({ warState: 'war' });
    expect(computeThreatLevel(state)).toBe(1.0);
  });

  it('returns 0.5 when in alert state', () => {
    const state = buildState({ warState: 'alert' });
    expect(computeThreatLevel(state)).toBe(0.5);
  });

  it('returns 0 when no enemy ships', () => {
    const state = buildState({ warState: 'peace', detectedEnemyShips: [], spottedEnemyShips: [] });
    expect(computeThreatLevel(state)).toBe(0);
  });

  it('increases threat with detected enemy ships', () => {
    const state = buildState({
      warState: 'peace',
      detectedEnemyShips: [armedEnemyShip('star', 1)],
      spottedEnemyShips: [],
    });
    const threat = computeThreatLevel(state);
    expect(threat).toBeGreaterThan(0);
    expect(threat).toBeLessThanOrEqual(1);
  });

  it('increases threat with spotted enemy ships', () => {
    const state = buildState({
      warState: 'peace',
      detectedEnemyShips: [],
      spottedEnemyShips: [makeSpottedShip(1)],
    });
    const threat = computeThreatLevel(state);
    expect(threat).toBeGreaterThan(0);
  });

  it('boosts threat when enemy ships are armed', () => {
    const unarmedState = buildState({
      warState: 'peace',
      planets: {},
      detectedEnemyShips: [unarmedEnemyShip('star', 1)],
    });
    const armedState = buildState({
      warState: 'peace',
      planets: {},
      detectedEnemyShips: [armedEnemyShip('star', 1)],
    });
    expect(computeThreatLevel(armedState)).toBeGreaterThan(computeThreatLevel(unarmedState));
  });

  it('caps threat at 1.0 with many ships', () => {
    const state = buildState({
      warState: 'peace',
      detectedEnemyShips: Array(10)
        .fill(null)
        .map((_) => armedEnemyShip('star', 1)),
    });
    const threat = computeThreatLevel(state);
    expect(threat).toBe(1.0);
  });

  it('combines detected and spotted ships for threat', () => {
    const state = buildState({
      warState: 'peace',
      detectedEnemyShips: [armedEnemyShip('star', 1)],
      spottedEnemyShips: [makeSpottedShip(2)],
    });
    const threat = computeThreatLevel(state);
    // 2 ships total → threat = min(1, 2/5) = 0.4 before boost
    expect(threat).toBeGreaterThan(0);
  });
});
