import { describe, expect, it } from 'vitest';
import type { PlanetWithStats, Player, Ship, ShipComponent, ShipHullSize } from '@mooo/shared';
import { computeShipCost, standingValueOfPp } from '@mooo/shared';
import { evaluateAttackCampaign } from '../attackCampaign.js';
import { DEFAULT_AI_CONFIG } from '../config.js';
import type { AiGameState } from '../types.js';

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
  defense_cost: 500,
  detection_range: 0.05,
  ship_detection_range: 0.01,
  ftl_speed: 0.0125,
  max_ship_range: 1,
  empire_focus: 'shipResources',
  can_redirect_ships: 0,
  can_intercept: 0,
  colonizable_env: ['terran'],
  terraform_level: 0,
  research_points: 0,
  colony_multiplier: 1,
  surrender_chance: 0.2,
  xeno_friendliness: 1,
  turn: 15,
  status: 'active',
  troop_attack: 1,
  troop_factor: 0.5,
  troop_regeneration: 0.1,
  credits: 1000,
  credits_per_gdp: 0.2,
  trade_revenue_base: 0.5,
  aggression_factor: 1,
  war_threshold_pp: 1000,
  ai_difficulty: 'medium',
};

const HULLS: ShipHullSize[] = [
  { name: 'tiny', slots: 2, base_cost: 50, base_hp: 10 },
  { name: 'small', slots: 4, base_cost: 100, base_hp: 20 },
] as ShipHullSize[];

const COMPONENTS: ShipComponent[] = [
  {
    name: 'ftl_drive',
    slot_cost: 2,
    production_cost: 100,
    min_hull_size: 'small',
    effects: { ftl: true },
  },
  {
    name: 'troop_pod',
    slot_cost: 2,
    production_cost: 40,
    min_hull_size: null,
    effects: { troops: 1 },
  },
  {
    name: 'weapon_laser',
    slot_cost: 2,
    production_cost: 40,
    min_hull_size: null,
    effects: { attack: 2 },
  },
] as ShipComponent[];

const DEFAULT_DESIGNS = [
  { name: 'Troop Transport', hull_size: 'tiny', components: ['troop_pod'] },
  {
    name: 'Interstellar Troop Transport',
    hull_size: 'small',
    components: ['ftl_drive', 'troop_pod'],
  },
  { name: 'Destroyer', hull_size: 'small', components: ['ftl_drive', 'weapon_laser'] },
];

function planet(overrides: Partial<PlanetWithStats> = {}): PlanetWithStats {
  return {
    id: 10,
    star_id: 2,
    name: 'Enemy World',
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 10,
    owner_id: 2,
    industry: 0,
    population: 5,
    defense: 0,
    troops: 2.5,
    pollution: 0,
    focus: 'industryResources',
    lockedSliders: '',
    shipResources: 0,
    defenseResources: 0,
    industryResources: 0,
    ecoResources: 100,
    researchResources: 0,
    terraform_progress: 0,
    terraform_count: 0,
    stats: {
      useable_industry: 0,
      max_industry: 0,
      current_gdp: 10,
      clean_eco_cost: 0,
      bonus: { gdp: 1 },
    },
    ...overrides,
  } as PlanetWithStats;
}

function state(overrides: Partial<AiGameState> = {}): AiGameState {
  return {
    turn: 15,
    player: { ...PLAYER, max_ship_range: 1 },
    opponents: {
      '2': {
        ...PLAYER,
        id: 2,
        name: 'Opponent',
        techBonuses: {},
      },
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
        type: 'yellow',
        name: 'Beta',
        x: 0.6,
        y: 0.5,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ] as AiGameState['stars'],
    planets: {
      '1': planet({ id: 1, star_id: 1, owner_id: 1, name: 'Earth' }),
    },
    exploredPlanets: {
      '10': planet(),
    },
    exploredStarIds: [1, 2],
    ships: [
      {
        id: 1,
        owner_id: 1,
        design_id: 1,
        name: 'Destroyer',
        location_type: 'star',
        location_id: 1,
        dest_star_id: null,
        transit_progress: 0,
        origin_x: null,
        origin_y: null,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        fleet_id: null,
        dispatched_this_turn: 0,
        design: {
          id: 1,
          name: 'Destroyer',
          hull_size: 'small',
          components: ['ftl_drive', 'weapon_laser'],
          owner_id: 1,
        },
      } as Ship,
    ],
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
    shipDesigns: [
      {
        id: 1,
        name: 'Destroyer',
        hull_size: 'small',
        components: ['ftl_drive', 'weapon_laser'],
        owner_id: 1,
      },
    ],
    shipBuildQueues: {},
    hullSizes: HULLS,
    shipComponents: COMPONENTS,
    planetSpecials: [],
    starTypes: [],
    warState: 'peace',
    battleResults: [],
    lastTurnPlanetsLost: 0,
    diplomaticStates: [{ opponentId: 2, standing: 0, posture: 'hostile' }],
    creditIncomePerTurn: 100,
    tradeIncomeByOpponent: {},
    defaultShipDesigns: DEFAULT_DESIGNS,
    techNamesByPlayer: { '1': [], '2': [] },
    ...overrides,
  };
}

describe('evaluateAttackCampaign', () => {
  it('values a profitable conquest against a neutral opponent', () => {
    const campaign = evaluateAttackCampaign(state(), 2, DEFAULT_AI_CONFIG);
    expect(campaign.approved).toBe(true);
    expect(campaign.targetPlanetIds).toEqual([10]);
    expect(campaign.totalGain).toBeGreaterThan(0);
  });

  it('values lost troops using the default non-FTL troop transport', () => {
    const campaign = evaluateAttackCampaign(state(), 2, DEFAULT_AI_CONFIG);
    const planetEstimate = campaign.planets[0];
    const transportCost = computeShipCost('tiny', ['troop_pod'], HULLS, COMPONENTS);
    expect(transportCost).toBe(90);
    expect(planetEstimate.troopCostStanding).toBeCloseTo(
      standingValueOfPp(planetEstimate.troopLosses * transportCost, 100),
      5
    );
  });

  it('counts lost trade income over 10 turns and the trade break penalty', () => {
    const campaign = evaluateAttackCampaign(
      state({
        diplomaticStates: [{ opponentId: 2, standing: 0, posture: 'hostile', tradeActive: true }],
        tradeIncomeByOpponent: { '2': 10 },
      }),
      2,
      DEFAULT_AI_CONFIG
    );
    expect(campaign.tradeLossStanding).toBe(2); // 10 * 10 credits / 100 income * 2
    expect(campaign.tradeBreakPenalty).toBe(5);
  });

  it('includes breaking an existing treaty as a diplomatic cost', () => {
    const campaign = evaluateAttackCampaign(
      state({
        diplomaticStates: [
          { opponentId: 2, standing: 0, posture: 'hostile', treaty: 'non_aggression' },
        ],
      }),
      2,
      DEFAULT_AI_CONFIG
    );
    expect(campaign.treatyBreakPenalty).toBe(15);
    expect(campaign.totalCost).toBeGreaterThan(
      campaign.shipLossStanding + campaign.troopLossStanding
    );
  });

  it('rejects an attack when treaty/trade costs exceed the planet gain', () => {
    const campaign = evaluateAttackCampaign(
      state({
        exploredPlanets: { '10': planet({ population: 1, troops: 0.5 }) },
        diplomaticStates: [
          {
            opponentId: 2,
            standing: 0,
            posture: 'hostile',
            treaty: 'alliance',
            tradeActive: true,
          },
        ],
        tradeIncomeByOpponent: { '2': 500 },
      }),
      2,
      DEFAULT_AI_CONFIG
    );
    expect(campaign.approved).toBe(false);
  });

  it('excludes the defender planet-loss standing penalty from cost', () => {
    // Cost should contain only military, trade and diplomatic-transition terms.
    const campaign = evaluateAttackCampaign(state(), 2, DEFAULT_AI_CONFIG);
    expect(campaign.totalCost).toBe(
      campaign.shipLossStanding +
        campaign.troopLossStanding +
        campaign.tradeLossStanding +
        campaign.tradeBreakPenalty +
        campaign.treatyBreakPenalty +
        campaign.warDeclarationPenalty
    );
  });
});
