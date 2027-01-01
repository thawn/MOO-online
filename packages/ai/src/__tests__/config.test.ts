import { describe, it, expect } from 'vitest';
import { DEFAULT_AI_CONFIG, resolveAiConfig } from '../config.js';
import { getDiplomacyActions } from '../diplomacyStrategy.js';
import { getResearchActions } from '../researchStrategy.js';
import {
  estimateOwnMilitaryStrength,
  estimateVisibleEnemyMilitary,
  estimateVisibleEnemyMilitaryByOpponent,
  hasMilitaryAdvantageOver,
} from '../scoring.js';
import { scoreColonizePlanet, scoreInvadePlanet, getInvasionTargets } from '../ship/targets.js';
import { getBuildActions, getMovementActions } from '../shipStrategy.js';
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
    industry: 50,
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

function buildState(overrides: Partial<AiGameState> = {}): AiGameState {
  return {
    turn: 10,
    player: PLAYER,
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
    ],
    planets: { '1': makePlanet() },
    exploredPlanets: {},
    exploredStarIds: [1],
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

describe('AiConfig', () => {
  it('exposes defaults matching current AI behavior', () => {
    expect(DEFAULT_AI_CONFIG.economy.minResearchPct).toBe(20);
    expect(DEFAULT_AI_CONFIG.economy.industryPriority).toBe(1);
    expect(DEFAULT_AI_CONFIG.research.rangeTechBonus).toBe(60);
    expect(DEFAULT_AI_CONFIG.military.minWarships).toBe(4);
    expect(DEFAULT_AI_CONFIG.military.warshipBuffer).toBe(2);
    expect(DEFAULT_AI_CONFIG.military.militaryRatioToOpponent).toBe(1);
    expect(DEFAULT_AI_CONFIG.military.offensiveMilitaryRatio).toBe(1);
    expect(DEFAULT_AI_CONFIG.military.weakerOpponentBonus).toBe(100);
    expect(DEFAULT_AI_CONFIG.expansion.warInvasionMultiplier).toBe(1.5);
    expect(DEFAULT_AI_CONFIG.expansion.attractiveColonizeScore).toBe(20);
    expect(DEFAULT_AI_CONFIG.expansion.requiredRangeTechLevel).toBe(4);
    expect(DEFAULT_AI_CONFIG.economy.shipWeightMilitary).toBe(3);
    expect(DEFAULT_AI_CONFIG.economy.minMilitaryShipPct).toBe(15);
    expect(DEFAULT_AI_CONFIG.diplomacy.breakStandingDelta).toBe(2);
    expect(DEFAULT_AI_CONFIG.diplomacy.treatyThresholdMultiplier).toEqual({
      ceasefire: 1.25,
      peace: 1.5,
      non_aggression: 1.5,
      mutual_defense: 2,
      alliance: 3,
    });
  });

  it('deep-merges partial overrides without clobbering siblings', () => {
    const resolved = resolveAiConfig({
      military: { minWarships: 9 },
      expansion: { requiredRangeTechLevel: 6 },
      economy: { shipWeightMilitary: 5 },
    });
    expect(resolved.military.minWarships).toBe(9);
    expect(resolved.military.maxQueueItems).toBe(3);
    expect(resolved.economy.minResearchPct).toBe(20);
    expect(resolved.economy.shipWeightMilitary).toBe(5);
    expect(resolved.economy.minMilitaryShipPct).toBe(15);
    expect(resolved.expansion.requiredRangeTechLevel).toBe(6);
    expect(resolved.expansion.attractiveColonizeScore).toBe(20);
    expect(resolveAiConfig().military.minWarships).toBe(4);
  });
});

describe('configurable scoring', () => {
  it('estimateVisibleEnemyMilitary counts armed ships, spotted ships, and defended planets', () => {
    const state = buildState({
      detectedEnemyShips: [
        { id: 1, design: { components: ['weapon_laser'] } } as unknown as Ship,
        { id: 2, design: { components: ['ftl_drive'] } } as unknown as Ship,
      ],
      spottedEnemyShips: [{ id: 3 } as never],
      exploredPlanets: {
        '2': makePlanet({ id: 2, star_id: 2, owner_id: 2, defense: 3 }),
      },
    });
    expect(estimateVisibleEnemyMilitary(state)).toBe(2);
  });

  it('applies colony scoring weights from config', () => {
    const planet = {
      id: 1,
      star_id: 1,
      max_pop: 10,
      environment: 'terran',
      special: 'rich',
      owner_id: null,
    };
    const base = scoreColonizePlanet(planet, PLAYER);
    const tuned = scoreColonizePlanet(
      planet,
      PLAYER,
      resolveAiConfig({
        expansion: { colonizePopWeight: 10, optimalEnvBonus: 0, specialBonus: 0 },
      })
    );
    expect(base).toBe(10 * 2 + 50);
    expect(tuned).toBe(10 * 10);
  });

  it('applies invasion aggression and war multiplier from config', () => {
    const planet = {
      id: 1,
      star_id: 1,
      max_pop: 10,
      population: 5,
      owner_id: 2,
      defense: 1,
    };
    const base = scoreInvadePlanet(planet, PLAYER, buildState({ warState: 'war' }));
    const aggressive = scoreInvadePlanet(
      planet,
      PLAYER,
      buildState({ warState: 'war' }),
      resolveAiConfig({ military: { aggression: 2 } })
    );
    expect(aggressive).toBe(base * 2);
  });
});

describe('configurable diplomacy', () => {
  it('breakStandingDelta threshold prevents treaty breaks', () => {
    const state = buildState({
      diplomaticStates: [
        {
          opponentId: 2,
          standing: -60,
          previousStanding: 20,
          treaty: 'non_aggression',
          lastProposalTurn: 5,
        },
      ],
    });
    const base = getDiplomacyActions(state);
    expect(base.some((a) => a.type === 'breakTreaty')).toBe(true);
    const tuned = getDiplomacyActions(
      state,
      resolveAiConfig({ diplomacy: { breakStandingDelta: 100 } })
    );
    expect(tuned.some((a) => a.type === 'breakTreaty')).toBe(false);
  });

  it('proposeProbabilityThreshold suppresses treaty proposals', () => {
    const state = buildState({
      diplomaticStates: [{ opponentId: 2, standing: 80 }],
    });
    expect(getDiplomacyActions(state).length).toBeGreaterThan(0);
    expect(
      getDiplomacyActions(
        state,
        resolveAiConfig({
          diplomacy: { proposeProbabilityThreshold: 1.1, tradeProbabilityThreshold: 1.1 },
        })
      ).length
    ).toBe(0);
  });
});

describe('configurable research focus', () => {
  it('respects focusPriority ordering when multiple conditions apply', () => {
    const state = buildState({
      stars: [
        ...buildState().stars,
        {
          id: 2,
          type: 'blue',
          name: 'Alpha',
          x: 0.6,
          y: 0.5,
          system_focus: null,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ],
      exploredPlanets: {
        '2': makePlanet({ id: 2, star_id: 2, owner_id: null, environment: 'barren' }),
      },
      detectedEnemyShips: [{ id: 1, design: { components: ['weapon_laser'] } } as unknown as Ship],
    });

    const base = getResearchActions(state);
    expect(base.find((a) => a.type === 'setResearch' && a.researchFocus)?.researchFocus).toBe(
      'defense'
    );

    const tuned = getResearchActions(
      state,
      resolveAiConfig({ research: { focusPriority: ['planetology', 'defense', 'propulsion'] } })
    );
    expect(tuned.find((a) => a.type === 'setResearch' && a.researchFocus)?.researchFocus).toBe(
      'planetology'
    );
  });
});

describe('offensive behavior when opponent has less visible military', () => {
  const armedShip = (id: number, ownerId: number, starId: number): Ship =>
    ({
      id,
      owner_id: ownerId,
      location_type: 'star',
      location_id: starId,
      design: { components: ['weapon_laser'] },
    }) as unknown as Ship;

  const twoStars = () => [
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

  it('estimates own and per-opponent visible military strength', () => {
    const state = buildState({
      planets: { '1': makePlanet({ id: 1, owner_id: 1, defense: 2 }) },
      ships: [
        armedShip(1, 1, 1),
        { ...armedShip(2, 1, 1), design: { components: ['ftl_drive'] } } as unknown as Ship,
      ],
      detectedEnemyShips: [armedShip(3, 2, 2)],
      spottedEnemyShips: [{ id: 4, owner_id: 3 } as never],
      exploredPlanets: {
        '10': makePlanet({ id: 10, star_id: 2, owner_id: 2, defense: 1 }),
      },
    });

    expect(estimateOwnMilitaryStrength(state)).toBe(1.5);
    const byOpponent = estimateVisibleEnemyMilitaryByOpponent(state);
    expect(byOpponent.get(2)).toBe(1.5);
    expect(byOpponent.get(3)).toBe(0.5);
    expect(estimateVisibleEnemyMilitary(state)).toBe(2);
    expect(hasMilitaryAdvantageOver(state, 2, 1)).toBe(false);
    expect(hasMilitaryAdvantageOver(state, 2, 0.5)).toBe(true);
  });

  it('targets planets of weaker opponents even when locally defended', () => {
    const state = buildState({
      stars: twoStars(),
      player: { ...PLAYER, max_ship_range: 0.5 },
      ships: [armedShip(1, 1, 1), armedShip(2, 1, 1)],
      detectedEnemyShips: [armedShip(3, 2, 2)],
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 2,
          owner_id: 2,
          environment: 'terran',
          population: 5,
          defense: 0,
        }),
      },
    });

    const targets = getInvasionTargets(state, resolveAiConfig());
    expect(targets.some((t) => t.planetId === 10)).toBe(true);

    const cautious = getInvasionTargets(
      state,
      resolveAiConfig({ military: { offensiveMilitaryRatio: 5 } })
    );
    expect(cautious.some((t) => t.planetId === 10)).toBe(false);
  });

  it('builds offensive ships and transports after expansion completes and a weaker opponent is seen', () => {
    const base = buildState();
    const state = buildState({
      turn: 15,
      player: { ...PLAYER, max_ship_range: 0.5 },
      exploredStarIds: [1, 2, 3],
      research: {
        ...base.research,
        maxLevels: { ...base.research.maxLevels, propulsion: 4, sociology: 4 },
      },
      stars: [
        ...twoStars(),
        {
          id: 3,
          type: 'red',
          name: 'Gamma',
          x: 0.6,
          y: 0.5,
          system_focus: null,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ],
      planets: {
        '1': makePlanet({ id: 1, star_id: 1, owner_id: 1, industry: 96 }),
        '2': makePlanet({ id: 2, star_id: 2, owner_id: 1, industry: 96 }),
        '3': makePlanet({ id: 3, star_id: 3, owner_id: 1, industry: 96 }),
      },
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 2,
          owner_id: 2,
          environment: 'terran',
          population: 5,
          defense: 0,
        }),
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
    });

    const actions = getBuildActions(state, resolveAiConfig());
    expect(actions.some((a) => a.type === 'buildShip' && a.designId === 1)).toBe(true);
    expect(actions.some((a) => a.type === 'buildShip' && a.designId === 2)).toBe(true);
  });

  it('sends warships toward a weaker opponent planet after expansion completes, even without detected ships', () => {
    const base = buildState();
    const state = buildState({
      stars: twoStars(),
      player: { ...PLAYER, max_ship_range: 0.5 },
      exploredStarIds: [1, 2],
      research: {
        ...base.research,
        maxLevels: { ...base.research.maxLevels, propulsion: 4, sociology: 4 },
      },
      ships: [armedShip(1, 1, 1)],
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 2,
          owner_id: 2,
          environment: 'terran',
          population: 5,
          defense: 0,
        }),
      },
    });

    const actions = getMovementActions(state, resolveAiConfig());
    const warshipMove = actions.find((a) => a.type === 'moveShip' && a.shipId === 1);
    expect(warshipMove).toBeDefined();
    if (warshipMove && warshipMove.type === 'moveShip') {
      expect(warshipMove.destStarId).toBe(2);
    }
  });
});
