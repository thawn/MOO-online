import { describe, expect, it } from 'vitest';
import type { PlanetWithStats, Player, Ship, ShipComponent, ShipHullSize } from '@mooo/shared';
import { computeShipCost, standingValueOfPp } from '@mooo/shared';
import { evaluateAttackCampaign } from '../attackCampaign.js';
import { createPlanningContext } from '../planningContext.js';
import { evaluateCampaignCanWin, reconcileAttackCampaigns } from '../attackCampaignLifecycle.js';
import {
  getActiveCampaignNeeds,
  getCampaignTransferTroopActions,
  getCampaignTransportStatus,
} from '../attackCampaignExecution.js';
import { getMovementActions } from '../ship/movement.js';
import { getBuildActions } from '../ship/build.js';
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
  warp_field_disruptor: 0,
  deep_warp_bubble: 0,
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

describe('attack campaign lifecycle', () => {
  const troopDesigns = [
    {
      id: 1,
      name: 'Destroyer',
      hull_size: 'small',
      components: ['ftl_drive', 'weapon_laser'],
      owner_id: 1,
    },
    {
      id: 2,
      name: 'Interstellar Troop Transport',
      hull_size: 'small',
      components: ['ftl_drive', 'troop_pod'],
      owner_id: 1,
    },
    {
      id: 3,
      name: 'Troop Transport',
      hull_size: 'tiny',
      components: ['troop_pod'],
      owner_id: 1,
    },
  ];

  function activeCampaign(
    targets: Array<{ planetId: number; starId: number; origin?: 'initial' | 'expansion' }>,
    extra: Partial<NonNullable<AiGameState['attackCampaigns']>[number]> = {}
  ): AiGameState['attackCampaigns'] {
    return [
      {
        opponentId: 2,
        targetPlanets: targets.map((target) => ({
          planetId: target.planetId,
          starId: target.starId,
          origin: target.origin ?? 'initial',
          addedTurn: 0,
        })),
        status: 'active',
        capturedInitialTargets: 0,
        unwinnableTurns: 0,
        createdTurn: 0,
        updatedTurn: 0,
        abandonedTurn: 0,
        abandonReason: '',
        ...extra,
      },
    ];
  }

  function atWar(extra: Partial<AiGameState> = {}): AiGameState {
    return state({
      shipDesigns: troopDesigns,
      warState: 'war',
      diplomaticStates: [{ opponentId: 2, standing: 0, posture: 'war', treaty: 'war' }],
      attackCampaigns: activeCampaign([{ planetId: 10, starId: 2 }]),
      ...extra,
    });
  }

  function transportShip(
    id: number,
    designId: number,
    components: string[],
    overrides: Partial<Ship> = {}
  ): Ship {
    return {
      id,
      owner_id: 1,
      design_id: designId,
      name: 'Transport',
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
      troops: 1,
      design: { id: designId, name: 'Transport', hull_size: 'small', components, owner_id: 1 },
      ...overrides,
    } as Ship;
  }

  it('evaluates can-win feasibility against current defenders', () => {
    const s = atWar();
    expect(evaluateCampaignCanWin(s, 2, [10], DEFAULT_AI_CONFIG).canWin).toBe(true);

    const stronger = state({
      ...s,
      detectedEnemyShips: Array.from({ length: 5 }, (_, i) => ({
        ...transportShip(i + 100, 2, ['ftl_drive', 'weapon_laser']),
        owner_id: 2,
        location_type: 'star' as const,
        location_id: 2,
      })),
    });
    const result = evaluateCampaignCanWin(stronger, 2, [10], DEFAULT_AI_CONFIG);
    expect(result.opponentStronger).toBe(true);
    expect(result.canWin).toBe(false);
  });

  it('abandons only after consecutive unwinnable turns and resets on recovery', () => {
    const base = atWar();
    const strongerShips = Array.from({ length: 5 }, (_, i) => ({
      ...transportShip(i + 100, 2, ['ftl_drive', 'weapon_laser']),
      owner_id: 2,
      location_type: 'star' as const,
      location_id: 2,
    }));

    let s = state({ ...base, detectedEnemyShips: strongerShips });
    let updates = reconcileAttackCampaigns(s, DEFAULT_AI_CONFIG);
    expect(updates[0]?.campaign.status).toBe('active');
    expect(updates[0]?.campaign.unwinnableTurns).toBe(1);

    s = state({ ...s, attackCampaigns: [updates[0]!.campaign] });
    updates = reconcileAttackCampaigns(s, DEFAULT_AI_CONFIG);
    expect(updates[0]?.campaign.unwinnableTurns).toBe(2);

    // Reinforcements arrive: counter resets, no abandonment.
    s = state({ ...s, detectedEnemyShips: [], attackCampaigns: [updates[0]!.campaign] });
    updates = reconcileAttackCampaigns(s, DEFAULT_AI_CONFIG);
    expect(updates[0]?.campaign.unwinnableTurns).toBe(0);
    expect(updates[0]?.campaign.status).toBe('active');

    // Three consecutive failures abandon.
    let camp = updates[0]!.campaign;
    for (let i = 0; i < 3; i++) {
      s = state({ ...s, detectedEnemyShips: strongerShips, attackCampaigns: [camp] });
      updates = reconcileAttackCampaigns(s, DEFAULT_AI_CONFIG);
      camp = updates[0]!.campaign;
    }
    expect(camp.status).toBe('abandoned');
  });

  it('expands only after the first target is captured while winning', () => {
    const candidate = planet({ id: 11, star_id: 2, population: 10 });
    const before = atWar({
      exploredPlanets: { '10': planet(), '11': candidate },
    });
    let updates = reconcileAttackCampaigns(before, DEFAULT_AI_CONFIG);
    const unchanged = updates[0]?.campaign ?? before.attackCampaigns![0];
    expect(unchanged.targetPlanets.map((t) => t.planetId)).toEqual([10]);

    const captured = state({
      ...before,
      planets: {
        ...before.planets,
        '10': planet({ id: 10, star_id: 2, owner_id: 1 }),
      },
    });
    updates = reconcileAttackCampaigns(captured, DEFAULT_AI_CONFIG);
    const updated = updates[0]!.campaign;
    expect(updated.capturedInitialTargets).toBe(1);
    expect(updated.targetPlanets.map((t) => t.planetId)).toContain(11);
    expect(updated.targetPlanets.find((t) => t.planetId === 11)?.origin).toBe('expansion');
  });

  it('drops expansion targets before abandoning a still-winnable original campaign', () => {
    const s = atWar({
      stars: [
        ...state().stars,
        {
          id: 3,
          type: 'yellow',
          name: 'Gamma',
          x: 0.7,
          y: 0.5,
          system_focus: null,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ] as AiGameState['stars'],
      exploredPlanets: {
        '10': planet(),
        '11': planet({ id: 11, star_id: 3, defense: 5, population: 10 }),
      },
      attackCampaigns: activeCampaign(
        [
          { planetId: 10, starId: 2, origin: 'initial' },
          { planetId: 11, starId: 3, origin: 'expansion' },
        ],
        { capturedInitialTargets: 0 }
      ),
    });
    const updates = reconcileAttackCampaigns(s, DEFAULT_AI_CONFIG);
    const campaign = updates[0]!.campaign;
    expect(campaign.status).toBe('active');
    expect(campaign.targetPlanets.map((t) => t.planetId)).toEqual([10]);
  });

  it('sends multiple loaded FTL transports to the same campaign planet', () => {
    const s = atWar({
      attackCampaigns: activeCampaign([{ planetId: 10, starId: 2 }]),
      exploredPlanets: { '10': planet({ population: 4, defense: 0 }) },
      ships: [
        ...state().ships,
        transportShip(2, 2, ['ftl_drive', 'troop_pod'], { id: 2 }),
        transportShip(3, 2, ['ftl_drive', 'troop_pod'], { id: 3 }),
        transportShip(4, 2, ['ftl_drive', 'troop_pod'], { id: 4 }),
      ],
    });
    const moves = getMovementActions(s).filter((a) => a.type === 'moveShip');
    const transportMoves = moves.filter((a) => [2, 3, 4].includes(a.shipId));
    expect(transportMoves.length).toBeGreaterThanOrEqual(2);
    expect(transportMoves.every((m) => m.destStarId === 2 || m.destPlanetId === 10)).toBe(true);
  });

  it('does not send a non-FTL troop transport across stars', () => {
    const s = atWar({
      ships: [...state().ships, transportShip(2, 3, ['troop_pod'], { id: 2 })],
    });
    const moves = getMovementActions(s).filter((a) => a.type === 'moveShip' && a.shipId === 2);
    expect(moves).toHaveLength(0);
  });

  it('builds FTL transports for cross-system campaigns and reloads empty FTL hulls with regular transports', () => {
    const s = atWar({
      attackCampaigns: activeCampaign([{ planetId: 10, starId: 2 }]),
    });
    const status = getCampaignTransportStatus(s, getActiveCampaignNeeds(s));
    expect(status.neededFtlHulls).toBeGreaterThan(0);
    expect(status.ftlDesign?.id).toBe(2);

    const withEmptyFtl = state({
      ...s,
      ships: Array.from({ length: 6 }, (_, i) =>
        transportShip(i + 2, 2, ['ftl_drive', 'troop_pod'], { id: i + 2, troops: 0 })
      ),
    });
    const reloadStatus = getCampaignTransportStatus(
      withEmptyFtl,
      getActiveCampaignNeeds(withEmptyFtl)
    );
    expect(reloadStatus.neededFtlHulls).toBe(0);
    expect(reloadStatus.neededRegularDonors).toBeGreaterThan(0);
    expect(reloadStatus.regularDesign?.id).toBe(3);
  });

  it('creates transferTroops actions to load empty FTL ships from regular transports', () => {
    const s = atWar({
      ships: [
        ...state().ships,
        transportShip(2, 2, ['ftl_drive', 'troop_pod'], { id: 2, troops: 0 }),
        transportShip(3, 3, ['troop_pod'], { id: 3, troops: 1 }),
      ],
    });
    const actions = getCampaignTransferTroopActions(s);
    expect(actions).toContainEqual({
      type: 'transferTroops',
      targetShipId: 2,
      donorShipIds: [3],
    });
  });

  it('queues the FTL design for cross-system campaign transport deficits', () => {
    const s = atWar({
      attackCampaigns: activeCampaign([{ planetId: 10, starId: 2 }]),
    });
    const builds = getBuildActions(s, DEFAULT_AI_CONFIG).filter((a) => a.type === 'buildShip');
    expect(builds.some((a) => a.designId === 2)).toBe(true);
  });
});

describe('planning context', () => {
  it('evaluates all campaigns once and shares the cached results', () => {
    const context = createPlanningContext(state());
    expect(context.campaigns.has(2)).toBe(true);
    const first = context.campaigns.get(2);
    const second = context.evaluateCampaign(2);
    expect(second).toBe(first);
  });
});
