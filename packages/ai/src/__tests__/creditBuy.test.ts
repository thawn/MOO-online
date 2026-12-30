import { describe, it, expect } from 'vitest';
import type {
  Player,
  ShipBuildQueueItem,
  ShipComponent,
  ShipDesign,
  ShipHullSize,
} from '@mooo/shared';
import type { AiGameState, BuildShipAction } from '../types.js';
import { DEFAULT_AI_CONFIG, resolveAiConfig } from '../config.js';
import { resolveDifficultyConfig } from '../difficulty.js';
import { applyCreditPurchases } from '../ship/creditBuy.js';

const PLAYER: Player = {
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
  colonizable_env: ['terran'],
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
  credits: 1000,
  credits_per_gdp: 0.5,
  trade_revenue_base: 0.5,
  aggression_factor: 1.0,
  war_threshold_pp: 1000,
  ai_difficulty: 'medium',
};

const HULLS: ShipHullSize[] = [{ id: 1, name: 'tiny', slots: 4, base_cost: 50, base_hp: 10 }];

const COMPONENTS: ShipComponent[] = [
  {
    id: 1,
    name: 'weapon_laser',
    slot_cost: 1,
    production_cost: 30,
    min_hull_size: null,
    effects: { attack: 1 },
    tech_name: null,
  },
  {
    id: 2,
    name: 'ftl_drive',
    slot_cost: 1,
    production_cost: 50,
    min_hull_size: null,
    effects: { ftl: true },
    tech_name: null,
  },
  {
    id: 3,
    name: 'colony_base',
    slot_cost: 1,
    production_cost: 100,
    min_hull_size: null,
    effects: { colonize: true },
    tech_name: null,
  },
  {
    id: 4,
    name: 'colony_pod',
    slot_cost: 1,
    production_cost: 20,
    min_hull_size: null,
    effects: { transport_pop: 1 },
    tech_name: null,
  },
  {
    id: 5,
    name: 'troop_pod',
    slot_cost: 1,
    production_cost: 20,
    min_hull_size: null,
    effects: { troops: 1 },
    tech_name: null,
  },
];

const WARSHIP: ShipDesign = {
  id: 1,
  name: 'Fighter',
  hull_size: 'tiny',
  components: ['weapon_laser'],
  owner_id: 1,
};
const SCOUT: ShipDesign = {
  id: 2,
  name: 'Scout',
  hull_size: 'tiny',
  components: ['ftl_drive'],
  owner_id: 1,
};
const COLONY_SHIP: ShipDesign = {
  id: 3,
  name: 'Colony',
  hull_size: 'tiny',
  components: ['ftl_drive', 'colony_base'],
  owner_id: 1,
};
const TROOP_SHIP: ShipDesign = {
  id: 4,
  name: 'Troop',
  hull_size: 'tiny',
  components: ['ftl_drive', 'troop_pod'],
  owner_id: 1,
};

function buildState(overrides: Partial<AiGameState> = {}): AiGameState {
  return {
    turn: 10,
    player: { ...PLAYER },
    opponents: {},
    stars: [],
    planets: {},
    exploredPlanets: {},
    exploredStarIds: [],
    ships: [],
    detectedEnemyShips: [],
    spottedEnemyShips: [],
    research: {} as unknown as AiGameState['research'],
    shipDesigns: [WARSHIP, SCOUT, COLONY_SHIP, TROOP_SHIP],
    shipBuildQueues: {},
    hullSizes: HULLS,
    shipComponents: COMPONENTS,
    planetSpecials: [],
    starTypes: [],
    warState: 'peace',
    battleResults: [],
    lastTurnPlanetsLost: 0,
    diplomaticStates: [],
    ...overrides,
  };
}

function queueItem(
  id: number,
  design: ShipDesign,
  overrides: Partial<ShipBuildQueueItem> = {}
): ShipBuildQueueItem {
  return {
    id,
    planet_id: 1,
    design_id: design.id,
    production_points_invested: 0,
    position: 0,
    is_trade_goods: 0,
    is_repeat: 0,
    credits_allocated: 0,
    design,
    ...overrides,
  };
}

function buildAction(design: ShipDesign): BuildShipAction {
  return { type: 'buildShip', starId: 1, designId: design.id };
}

describe('credit buy configuration', () => {
  it('has buy defaults in DEFAULT_AI_CONFIG', () => {
    expect(DEFAULT_AI_CONFIG.military.creditBuyEnabled).toBe(true);
    expect(DEFAULT_AI_CONFIG.military.creditBuyMinReserve).toBe(200);
    expect(DEFAULT_AI_CONFIG.military.creditBuyMaxFraction).toBe(0.5);
  });

  it('scales buy aggressiveness by difficulty preset', () => {
    const easy = resolveDifficultyConfig('easy').military;
    const medium = resolveDifficultyConfig('medium').military;
    const hard = resolveDifficultyConfig('hard').military;
    const impossible = resolveDifficultyConfig('impossible').military;

    expect(easy.creditBuyMinReserve).toBe(500);
    expect(easy.creditBuyMaxFraction).toBe(0.25);
    expect(medium.creditBuyMinReserve).toBe(200);
    expect(medium.creditBuyMaxFraction).toBe(0.5);
    expect(hard.creditBuyMinReserve).toBe(100);
    expect(hard.creditBuyMaxFraction).toBe(0.75);
    expect(impossible.creditBuyMinReserve).toBe(0);
    expect(impossible.creditBuyMaxFraction).toBe(1);
  });
});

describe('applyCreditPurchases', () => {
  it('does nothing when disabled', () => {
    const state = buildState({
      player: { ...PLAYER, credits: 100000 },
      shipBuildQueues: { '1': [queueItem(10, WARSHIP)] },
    });
    const builds = [buildAction(WARSHIP)];
    const actions = applyCreditPurchases(
      state,
      builds,
      resolveAiConfig({ military: { creditBuyEnabled: false } })
    );
    expect(actions).toEqual(builds);
  });

  it('does nothing when credits do not exceed the reserve', () => {
    const state = buildState({
      player: { ...PLAYER, credits: 200 },
      shipBuildQueues: { '1': [queueItem(10, WARSHIP)] },
    });
    const builds = [buildAction(WARSHIP)];
    const actions = applyCreditPurchases(state, builds);
    expect(actions).toEqual(builds);
  });

  it('accelerates an existing queue item', () => {
    const state = buildState({
      shipBuildQueues: {
        '1': [queueItem(10, WARSHIP, { production_points_invested: 50 })],
      },
    });
    const actions = applyCreditPurchases(state, []);
    expect(actions).toEqual([{ type: 'allocateCredits', queueItemId: 10 }]);
  });

  it('skips trade goods, repeat items, and already-complete items', () => {
    const state = buildState({
      shipBuildQueues: {
        '1': [
          queueItem(10, WARSHIP, { is_trade_goods: 1 }),
          queueItem(11, WARSHIP, { is_repeat: 1 }),
          queueItem(12, WARSHIP, { credits_allocated: 1000 }),
        ],
      },
    });
    expect(applyCreditPurchases(state, [])).toEqual([]);
  });

  it('marks newly built ships buyWithCredits within the budget', () => {
    // Budget: (520 - 200) * 0.5 = 160 credits
    const state = buildState({ player: { ...PLAYER, credits: 520 } });
    const builds = [buildAction(COLONY_SHIP), buildAction(WARSHIP), buildAction(SCOUT)];
    const actions = applyCreditPurchases(state, builds);
    const bought = actions.filter(
      (a): a is BuildShipAction => a.type === 'buildShip' && a.buyWithCredits === true
    );
    expect(bought).toHaveLength(1);
    expect(bought[0].designId).toBe(WARSHIP.id);
  });

  it('prioritizes warships over colony ships on a limited budget', () => {
    // Budget: (520 - 200) * 0.5 = 160 credits; warship costs 160, colony 400
    const state = buildState({ player: { ...PLAYER, credits: 520 } });
    const builds = [buildAction(COLONY_SHIP), buildAction(WARSHIP)];
    const actions = applyCreditPurchases(state, builds);

    const colony = actions.find(
      (a): a is BuildShipAction => a.type === 'buildShip' && a.designId === COLONY_SHIP.id
    );
    const warship = actions.find(
      (a): a is BuildShipAction => a.type === 'buildShip' && a.designId === WARSHIP.id
    );
    expect(colony?.buyWithCredits).toBeUndefined();
    expect(warship?.buyWithCredits).toBe(true);
  });

  it('prefers accelerating existing queue items over newly planned ships on ties', () => {
    // Budget 160; existing warship (160) and new warship (160) both cost 160
    const state = buildState({
      player: { ...PLAYER, credits: 520 },
      shipBuildQueues: { '1': [queueItem(10, WARSHIP)] },
    });
    const actions = applyCreditPurchases(state, [buildAction(WARSHIP)]);

    expect(actions).toContainEqual({ type: 'allocateCredits', queueItemId: 10 });
    const buys = actions.filter(
      (a): a is BuildShipAction => a.type === 'buildShip' && a.buyWithCredits === true
    );
    expect(buys).toHaveLength(0);
  });

  it('spends the remaining budget across multiple candidates', () => {
    // Budget: (840 - 200) * 0.5 = 320 credits → existing warship (160) + new warship (160)
    const state = buildState({
      player: { ...PLAYER, credits: 840 },
      shipBuildQueues: { '1': [queueItem(10, WARSHIP)] },
    });
    const actions = applyCreditPurchases(state, [buildAction(WARSHIP)]);

    expect(actions).toContainEqual({ type: 'allocateCredits', queueItemId: 10 });
    expect(actions).toContainEqual({
      type: 'buildShip',
      starId: 1,
      designId: WARSHIP.id,
      buyWithCredits: true,
    });
  });

  it('does not buy when budget is below every candidate cost', () => {
    // Budget: (420 - 200) * 0.5 = 110 credits, cheaper warship costs 160
    const state = buildState({ player: { ...PLAYER, credits: 420 } });
    const builds = [buildAction(WARSHIP)];
    expect(applyCreditPurchases(state, builds)).toEqual(builds);
  });
});
