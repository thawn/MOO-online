import { describe, it, expect } from 'vitest';
import { resolveAiConfig } from '../config.js';
import { runAITurn } from '../index.js';
import { getDiplomacyActions } from '../diplomacyStrategy.js';
import { getInvasionTargets } from '../ship/targets.js';
import { getBuildActions, getMovementActions } from '../shipStrategy.js';
import {
  canAttackOpponent,
  getOffensiveOpponentIds,
  getOffensiveWarDeclarationActions,
  getTreatyBlockedOpponentIds,
  getTreatyBreakTargets,
  getTreatyThresholdMultiplier,
  isTreatyBlockingAttack,
} from '../treaties.js';
import type { AiGameState } from '../types.js';
import type { PlanetWithStats, Player, Ship } from '@mooo/shared';
import { calculatePlanetStats } from '@mooo/shared';

const PLAYER: Player = {
  id: 1,
  diplomacy_enabled: 1,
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

const SPECIALS = [
  { special: 'inspiring', bonus_factor: 2, applied_to: 'research' as const, description: '' },
];

function makePlanet(overrides: Partial<PlanetWithStats> = {}): PlanetWithStats {
  const p = {
    id: 1,
    star_id: 1,
    name: 'Test',
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 9.6,
    owner_id: 1,
    industry: 96,
    population: 5,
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
  } as PlanetWithStats;
  return { ...p, stats: calculatePlanetStats(p, PLAYER, SPECIALS) };
}

const armedShip = (id: number, ownerId: number, starId: number): Ship =>
  ({
    id,
    owner_id: ownerId,
    location_type: 'star',
    location_id: starId,
    design: { components: ['ftl_drive', 'weapon_laser'] },
  }) as unknown as Ship;

function twoStars() {
  return [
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
      x: 0.56,
      y: 0.5,
      system_focus: null,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ];
}

function buildState(overrides: Partial<AiGameState> = {}): AiGameState {
  return {
    turn: 15,
    player: PLAYER,
    opponents: {},
    stars: twoStars(),
    planets: { '1': makePlanet({ id: 1, star_id: 1, owner_id: 1, industry: 96 }) },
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
    shipDesigns: [
      {
        id: 1,
        name: 'AI Fighter',
        hull_size: 'small',
        components: ['ftl_drive', 'weapon_laser'],
        owner_id: 1,
      },
      {
        id: 2,
        name: 'AI Troop Transport',
        hull_size: 'small',
        components: ['ftl_drive', 'troop_pod'],
        owner_id: 1,
      },
    ],
    shipBuildQueues: {},
    hullSizes: [],
    shipComponents: [],
    planetSpecials: SPECIALS,
    starTypes: [],
    warState: 'peace',
    battleResults: [],
    lastTurnPlanetsLost: 0,
    diplomaticStates: [],
    ...overrides,
  };
}

function enemyPlanet(overrides: Partial<PlanetWithStats> = {}): PlanetWithStats {
  return makePlanet({
    id: 10,
    star_id: 2,
    name: 'Enemy World',
    owner_id: 2,
    environment: 'terran',
    population: 5,
    defense: 0,
    industry: 0,
    ...overrides,
  });
}

describe('treaty attack thresholds', () => {
  it('raises the required military ratio by treaty type', () => {
    const state = buildState({
      ships: [armedShip(1, 1, 1), armedShip(2, 1, 1), armedShip(3, 1, 1), armedShip(4, 1, 1)],
      detectedEnemyShips: [armedShip(10, 2, 2), armedShip(11, 2, 2)],
    });

    expect(getTreatyThresholdMultiplier(undefined)).toBe(1);
    expect(getTreatyThresholdMultiplier('war')).toBe(1);
    expect(getTreatyThresholdMultiplier('trade')).toBe(1);
    expect(getTreatyThresholdMultiplier('ceasefire')).toBe(1.25);
    expect(getTreatyThresholdMultiplier('peace')).toBe(1.5);
    expect(getTreatyThresholdMultiplier('non_aggression')).toBe(1.5);
    expect(getTreatyThresholdMultiplier('mutual_defense')).toBe(2);
    expect(getTreatyThresholdMultiplier('alliance')).toBe(3);

    const nagState = buildState({
      ...state,
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'non_aggression' }],
    });
    // Own 4 vs enemy 2: 4 > 2*1.5=3 → allowed
    expect(canAttackOpponent(nagState, 2)).toBe(true);
    expect(isTreatyBlockingAttack(nagState, 2)).toBe(false);

    const mdState = buildState({
      ...state,
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'mutual_defense' }],
    });
    // 4 > 2*2=4 is false → blocked
    expect(canAttackOpponent(mdState, 2)).toBe(false);
    expect(isTreatyBlockingAttack(mdState, 2)).toBe(true);

    const allianceState = buildState({
      ...state,
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'alliance' }],
    });
    expect(canAttackOpponent(allianceState, 2)).toBe(false);
    expect(isTreatyBlockingAttack(allianceState, 2)).toBe(true);
  });

  it('only targets treaty partner planets when the increased threshold is met', () => {
    const state = buildState({
      ships: [armedShip(1, 1, 1), armedShip(2, 1, 1)],
      detectedEnemyShips: [armedShip(10, 2, 2)],
      exploredPlanets: { '10': enemyPlanet({ population: 10, max_pop: 12 }) },
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'non_aggression' }],
    });

    // Own 2 vs enemy 1: 2 > 1*1.5 → allowed
    expect(getInvasionTargets(state).some((t) => t.planetId === 10)).toBe(true);

    // Alliance requires 2 > 1*3 → blocked
    const allianceConfig = resolveAiConfig({
      diplomacy: {
        treatyThresholdMultiplier: {
          ceasefire: 1.25,
          peace: 1.5,
          non_aggression: 1.5,
          mutual_defense: 2,
          alliance: 3,
        },
      },
    });
    const allianceState = buildState({
      ...state,
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'alliance' }],
    });
    expect(getInvasionTargets(allianceState, allianceConfig).some((t) => t.planetId === 10)).toBe(
      false
    );
  });

  it('computes break targets only when the threshold is met and a target is visible', () => {
    const state = buildState({
      ships: [armedShip(1, 1, 1), armedShip(2, 1, 1)],
      detectedEnemyShips: [armedShip(10, 2, 2)],
      exploredPlanets: { '10': enemyPlanet({ population: 10, max_pop: 12 }) },
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'non_aggression' }],
    });
    expect(getTreatyBreakTargets(state)).toEqual([2]);

    const allianceState = buildState({
      ...state,
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'alliance' }],
    });
    expect(getTreatyBreakTargets(allianceState)).toEqual([]);

    const noTargetState = buildState({
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'non_aggression' }],
    });
    expect(getTreatyBreakTargets(noTargetState)).toEqual([]);
  });

  it('emits breakTreaty before offensive actions when attacking a treaty partner', () => {
    const state = buildState({
      ships: [armedShip(1, 1, 1), armedShip(2, 1, 1)],
      detectedEnemyShips: [armedShip(10, 2, 2)],
      exploredPlanets: { '10': enemyPlanet({ population: 10, max_pop: 12 }) },
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'non_aggression' }],
    });

    const actions = runAITurn(state);
    const breakIndex = actions.findIndex((a) => a.type === 'breakTreaty' && a.opponentId === 2);
    expect(breakIndex).toBeGreaterThanOrEqual(0);
    const moveIndex = actions.findIndex((a) => a.type === 'moveShip');
    expect(moveIndex).toBeGreaterThan(breakIndex);
    // Break first, then declarative war offer; no same-turn non-war proposal.
    const warIndex = actions.findIndex(
      (a) => a.type === 'offerTreaty' && a.opponentId === 2 && a.treatyType === 'war'
    );
    expect(warIndex).toBeGreaterThan(breakIndex);
    expect(
      actions.some((a) => a.type === 'offerTreaty' && a.opponentId === 2 && a.treatyType !== 'war')
    ).toBe(false);
  });

  it('does not move or build offensively against a treaty partner below the threshold', () => {
    const state = buildState({
      ships: [armedShip(1, 1, 1)],
      detectedEnemyShips: [armedShip(10, 2, 2), armedShip(11, 2, 2), armedShip(12, 2, 2)],
      exploredPlanets: { '10': enemyPlanet() },
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'non_aggression' }],
    });

    expect(getInvasionTargets(state).some((t) => t.planetId === 10)).toBe(false);
    const moves = getMovementActions(state).filter((a) => a.type === 'moveShip' && a.shipId === 1);
    expect(moves).toHaveLength(0);
    const builds = getBuildActions(state);
    expect(builds).toHaveLength(0);

    // Without a treaty, the same state still moves toward detected enemy ships.
    const hostileState = buildState({
      ...state,
      diplomaticStates: [],
    });
    expect(
      getMovementActions(hostileState).some((a) => a.type === 'moveShip' && a.shipId === 1)
    ).toBe(true);
  });

  it('excludes offensive opponents blocked by treaties from the offensive set', () => {
    const state = buildState({
      ships: [armedShip(1, 1, 1), armedShip(2, 1, 1)],
      detectedEnemyShips: [armedShip(10, 2, 2)],
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'alliance' }],
    });
    expect(getOffensiveOpponentIds(state).has(2)).toBe(false);
  });

  it('diplomacy strategy skips opponents already marked for a break', () => {
    const state = buildState({
      diplomaticStates: [{ opponentId: 2, standing: 80 }],
    });
    expect(getDiplomacyActions(state).length).toBeGreaterThan(0);
    expect(getDiplomacyActions(state, resolveAiConfig(), new Set([2]))).toEqual([]);
  });

  it('cannot attack or break a treaty while its goodwill lock is active', () => {
    const state = buildState({
      ships: [armedShip(1, 1, 1), armedShip(2, 1, 1)],
      detectedEnemyShips: [armedShip(10, 2, 2)],
      exploredPlanets: { '10': enemyPlanet() },
      diplomaticStates: [
        { opponentId: 2, standing: 50, treaty: 'non_aggression', treatyLocked: true },
      ],
    });

    expect(canAttackOpponent(state, 2)).toBe(false);
    expect(isTreatyBlockingAttack(state, 2)).toBe(true);
    expect(getTreatyBlockedOpponentIds(state).has(2)).toBe(true);
    expect(getTreatyBreakTargets(state)).toEqual([]);
    expect(getOffensiveOpponentIds(state).has(2)).toBe(false);

    const actions = runAITurn(state);
    expect(actions.some((a) => a.type === 'breakTreaty' && a.opponentId === 2)).toBe(false);
    expect(
      actions.some((a) => a.type === 'offerTreaty' && a.opponentId === 2 && a.treatyType === 'war')
    ).toBe(false);
    expect(getMovementActions(state).some((a) => a.type === 'moveShip' && a.shipId === 1)).toBe(
      false
    );
  });
});

describe('offensive war declarations', () => {
  it('declares war on a weaker opponent before offensive actions', () => {
    const state = buildState({
      ships: [armedShip(1, 1, 1), armedShip(2, 1, 1)],
      detectedEnemyShips: [armedShip(10, 2, 2)],
      exploredPlanets: { '10': enemyPlanet({ population: 10, max_pop: 12 }) },
    });
    const warActions = getOffensiveWarDeclarationActions(state);
    expect(warActions).toContainEqual(
      expect.objectContaining({
        type: 'offerTreaty',
        opponentId: 2,
        treatyType: 'war',
      })
    );

    const actions = runAITurn(state);
    const warIndex = actions.findIndex(
      (a) => a.type === 'offerTreaty' && a.treatyType === 'war' && a.opponentId === 2
    );
    const moveIndex = actions.findIndex((a) => a.type === 'moveShip');
    expect(warIndex).toBeGreaterThanOrEqual(0);
    expect(moveIndex).toBeGreaterThan(warIndex);
    // No duplicate war/treaty offer from the regular diplomacy pass.
    expect(actions.filter((a) => a.type === 'offerTreaty' && a.opponentId === 2)).toHaveLength(1);
  });

  it('does not declare war without an armed ship or when already at war', () => {
    const noArmed = buildState({
      detectedEnemyShips: [armedShip(10, 2, 2)],
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'non_aggression' }],
    });
    expect(getOffensiveWarDeclarationActions(noArmed)).toEqual([]);

    const alreadyAtWar = buildState({
      ships: [armedShip(1, 1, 1), armedShip(2, 1, 1)],
      detectedEnemyShips: [armedShip(10, 2, 2)],
      diplomaticStates: [{ opponentId: 2, standing: -60, treaty: 'war' }],
    });
    expect(getOffensiveWarDeclarationActions(alreadyAtWar)).toEqual([]);
  });
  it('does not start war against a neutral opponent despite military advantage', () => {
    const state = buildState({
      ships: [armedShip(1, 1, 1), armedShip(2, 1, 1)],
      detectedEnemyShips: [armedShip(10, 2, 2)],
      diplomaticStates: [{ opponentId: 2, standing: 50, posture: 'neutral' }],
    });
    expect(canAttackOpponent(state, 2)).toBe(false);
    expect(getOffensiveWarDeclarationActions(state)).toEqual([]);
  });

  it('starts war only after a hostile posture with military advantage', () => {
    const state = buildState({
      ships: [armedShip(1, 1, 1), armedShip(2, 1, 1)],
      detectedEnemyShips: [armedShip(10, 2, 2)],
      exploredPlanets: { '10': enemyPlanet({ population: 10, max_pop: 12 }) },
      diplomaticStates: [{ opponentId: 2, standing: -45, posture: 'hostile' }],
    });
    expect(getOffensiveWarDeclarationActions(state)).toContainEqual(
      expect.objectContaining({
        type: 'offerTreaty',
        opponentId: 2,
        treatyType: 'war',
      })
    );
  });
});
