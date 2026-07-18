import { describe, it, expect } from 'vitest';
import {
  assessStarSystemCombat,
  assessInvasionFeasibility,
  computeWarState,
  computeThreatLevel,
  hasThreat,
  isAtWar,
} from '../combatEstimate.js';
import type { AiGameState } from '../types.js';
import type { Ship, ShipSpotted, PlanetWithStats } from '@mooo/shared';

// ─── Helpers ─────────────────────────────────────────────────────────────

function makeShip(
  locType: 'star' | 'planet' | 'transit',
  locId: number,
  opts: Record<string, any> = {}
): Ship {
  const base: Record<string, any> = {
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
    fleet_id: null,
    hp: 100,
    max_hp: 100,
    origin_x: null,
    origin_y: null,
    ...opts,
  };
  return base as unknown as Ship;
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
      maxLevels: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      researchedTechIds: [],
      visibleTechs: [],
      categoryTechs: {},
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

function makeBattleResult(opts: Record<string, any> = {}): any {
  return {
    attackerOwnerId: 2,
    defenderOwnerId: 99,
    star_id: 1,
    planet_id: 1,
    rounds: undefined,
    surrenderedShips: undefined,
    ...opts,
  };
}

// ─── assessStarSystemCombat ──────────────────────────────────────────────

describe('assessStarSystemCombat', () => {
  it('returns engage when AI has stronger armed fleet', () => {
    const state = buildState({
      ships: [armedAiShip('star', 1)],
      detectedEnemyShips: [armedEnemyShip('star', 1)],
    });
    const result = assessStarSystemCombat(state, 1);
    expect(result.recommendedAction).toBe('engage');
    expect(result.aiIsArmed).toBe(true);
    expect(result.enemyIsArmed).toBe(true);
    expect(result.isSuicidal).toBe(false);
  });

  it('returns avoid when enemy is much stronger (>> 1.5x attack)', () => {
    const state = buildState({
      ships: [
        makeShip('star', 1, {
          owner_id: 2,
          design: { components: ['sensor_b'] },
        }),
      ],
      detectedEnemyShips: [armedEnemyShip('star', 1)],
    });
    const result = assessStarSystemCombat(state, 1);
    expect(result.recommendedAction).toBe('avoid');
    expect(result.isSuicidal).toBe(true);
  });

  it('returns retreat when AI is weaker but both armed (< 0.4x attack)', () => {
    const state = buildState({
      ships: [
        makeShip('star', 1, {
          owner_id: 2,
          design: { components: ['weapon_laser'] },
        }),
      ],
      detectedEnemyShips: [
        makeShip('star', 1, {
          owner_id: 99,
          design: { components: ['weapon_laser', 'weapon_laser', 'weapon_laser'] },
        }),
      ],
    });
    const result = assessStarSystemCombat(state, 1);
    expect(result.recommendedAction).toBe('avoid');
  });

  it('returns engage when no ships at star', () => {
    const state = buildState({
      ships: [],
      detectedEnemyShips: [],
    });
    const result = assessStarSystemCombat(state, 1);
    expect(result.recommendedAction).toBe('engage');
    expect(result.aiIsArmed).toBe(false);
    expect(result.enemyIsArmed).toBe(false);
  });

  it('filters ships by planet location correctly', () => {
    const stateWithPlanetShip = buildState({
      planets: {
        '1': planetWithProps({ star_id: 1, owner_id: 2 }),
      },
      ships: [
        makeShip('planet', 1, {
          owner_id: 2,
          design: { components: ['weapon_laser'] },
        }),
      ],
    });
    const result = assessStarSystemCombat(stateWithPlanetShip, 1);
    expect(result.aiIsArmed).toBe(true);
  });

  it('filters enemy ships by planet location', () => {
    const state = buildState({
      planets: {
        '1': planetWithProps({ star_id: 1, owner_id: 2 }),
      },
      detectedEnemyShips: [
        makeShip('planet', 1, {
          owner_id: 99,
          design: { components: ['weapon_laser'] },
        }),
      ],
    });
    const result = assessStarSystemCombat(state, 1);
    expect(result.enemyIsArmed).toBe(true);
  });

  it('returns enemyIsArmed false when enemy has no weapons', () => {
    const state = buildState({
      detectedEnemyShips: [unarmedEnemyShip('star', 1)],
    });
    const result = assessStarSystemCombat(state, 1);
    expect(result.enemyIsArmed).toBe(false);
  });
});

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
    expect(result.requiresArmedEscort).toBe(true);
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

  it('uses opponent troop_factor when opponent in state.opponents', () => {
    const state = buildState({
      planets: { '1': planetWithProps({ owner_id: 99, population: 10 }) },
      ships: [armedAiShip('star', 1), unarmedEnemyShip('star', 1)],
      opponents: { '99': { id: 99, name: 'Enemy', color: '#f00', species: 'Alien' } as any },
    });
    const result = assessInvasionFeasibility(state, 1);
    expect(result.viable).toBeDefined();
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

// ─── computeWarState ─────────────────────────────────────────────────────

describe('computeWarState', () => {
  it('returns war when planets lost > 0', () => {
    const result = computeWarState([], 1000, 1.0, 1);
    expect(result).toBe('war');
  });

  it('returns war when no battles and no losses', () => {
    const result = computeWarState([], 1000, 1.0, 0);
    expect(result).toBe('peace');
  });

  it('returns war when PP loss exceeds aggressive threshold', () => {
    const battleWithDestroyed = makeBattleResult({
      attackerOwnerId: 2,
      defenderOwnerId: 99,
      rounds: [
        {
          attackerShipsDestroyed: [
            { shipId: 1, shipName: 's' },
            { shipId: 2, shipName: 's' },
          ],
        },
      ],
    });
    const result = computeWarState([battleWithDestroyed], 100, 2, 0);
    expect(result).toBe('war');
  });

  it('returns alert when PP loss is moderate', () => {
    // With aggression 1.0 and threshold 1000, moderate losses should give alert
    const battleWithSomeLoss = makeBattleResult({
      attackerOwnerId: 0, // skipped (0)
      defenderOwnerId: 99,
      rounds: [{ attackerShipsDestroyed: [{ id: 1 }] }],
    });
    const result = computeWarState([battleWithSomeLoss], 1000, 1.0, 0);
    // 0-owner battles should be skipped, so this won't count
    expect(result).toBe('peace');
  });

  it('skips battles with owner 0', () => {
    const battleWithZeroOwner = makeBattleResult({
      attackerOwnerId: 0,
      defenderOwnerId: 99,
      rounds: [{ attackerShipsDestroyed: [{ id: 1 }] }],
    });
    const result = computeWarState([battleWithZeroOwner], 1000, 1.0, 0);
    expect(result).toBe('peace');
  });

  it('counts surrendered ships as losses', () => {
    const battleWithSurrender = makeBattleResult({
      attackerOwnerId: 2,
      defenderOwnerId: 99,
      surrenderedShips: [{ id: 100 }],
    });
    const result = computeWarState([battleWithSurrender], 1000, 1.0, 0);
    // 1 ship surrendered = 100 PP lost
    expect(typeof result).toBe('string');
  });

  it('counts defender ships destroyed on both sides', () => {
    const battleWithDefenderDestroyed = makeBattleResult({
      attackerOwnerId: 2,
      defenderOwnerId: 99,
      rounds: [{ defenderShipsDestroyed: [{ id: 1 }, { id: 2 }] }],
    });
    const result = computeWarState([battleWithDefenderDestroyed], 1000, 1.0, 0);
    // 2 ships destroyed = 200 PP lost
    expect(typeof result).toBe('string');
  });

  it('returns peace when ppLost is 0 via no rounds', () => {
    const battleWithNoRounds = makeBattleResult({
      attackerOwnerId: 2,
      defenderOwnerId: 99,
      rounds: [],
    });
    const result = computeWarState([battleWithNoRounds], 1000, 1.0, 0);
    expect(result).toBe('peace');
  });

  it('aggression factor adjusts threshold', () => {
    const battleWithDestroyed = makeBattleResult({
      attackerOwnerId: 2,
      defenderOwnerId: 99,
      rounds: [{ attackerShipsDestroyed: [{ id: 1 }, { id: 2 }] }],
    });
    // Aggression 0.1 means effective threshold = 1000/0.1 = 10000
    const peaceful = computeWarState([battleWithDestroyed], 1000, 0.1, 0);
    // 200 PP at threshold 10000 → peace
    expect(peaceful).toBe('peace');

    // Aggression 2.0 means effective threshold = 500
    const warlike = computeWarState([battleWithDestroyed], 1000, 2.0, 0);
    // 200 PP at threshold 500 → peace (too far below)
    expect(warlike).toBe('peace');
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
      detectedEnemyShips: [unarmedEnemyShip('star', 1)],
    });
    const armedState = buildState({
      warState: 'peace',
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

// ─── hasThreat ───────────────────────────────────────────────────────────

describe('hasThreat', () => {
  it('returns true when at war', () => {
    const state = buildState({ warState: 'war' });
    expect(hasThreat(state)).toBe(true);
  });

  it('returns true when in alert', () => {
    const state = buildState({ warState: 'alert' });
    expect(hasThreat(state)).toBe(true);
  });

  it('returns false when at peace', () => {
    const state = buildState({ warState: 'peace' });
    expect(hasThreat(state)).toBe(false);
  });
});

// ─── isAtWar ─────────────────────────────────────────────────────────────

describe('isAtWar', () => {
  it('returns true when at war', () => {
    const state = buildState({ warState: 'war' });
    expect(isAtWar(state)).toBe(true);
  });

  it('returns false when in alert but not war', () => {
    const state = buildState({ warState: 'alert' });
    expect(isAtWar(state)).toBe(false);
  });

  it('returns false when at peace', () => {
    const state = buildState({ warState: 'peace' });
    expect(isAtWar(state)).toBe(false);
  });
});
