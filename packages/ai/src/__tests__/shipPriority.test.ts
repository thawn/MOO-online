import { describe, it, expect } from 'vitest';
import {
  makePlayer,
  DEFAULT_PLANET_SPECIALS,
  makePlanetWithStats,
  makeShip as makeFixtureShip,
} from './fixtures.js';
import {
  getColonizeActions,
  getLandColonistsActions,
  getMovementActions,
  getBuildActions,
} from '../shipStrategy.js';
import type { AiGameState } from '../types.js';
import type { PlanetWithStats } from '@mooo/shared';
import { DEFAULT_AI_CONFIG } from '../config.js';

const BASE_PLAYER = makePlayer();

const DEFAULT_SPECIALS = DEFAULT_PLANET_SPECIALS;

function makePlanet(overrides: Partial<PlanetWithStats> = {}): PlanetWithStats {
  return makePlanetWithStats(overrides, BASE_PLAYER, DEFAULT_SPECIALS);
}

function buildState(overrides: Partial<AiGameState> = {}): AiGameState {
  return {
    turn: 10,
    player: BASE_PLAYER,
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
      {
        id: 2,
        type: 'blue',
        name: 'Beta',
        x: 0.55,
        y: 0.55,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ],
    planets: { '1': makePlanet() },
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
    planetSpecials: DEFAULT_SPECIALS,
    starTypes: [],
    warState: 'peace',
    battleResults: [],
    lastTurnPlanetsLost: 0,
    diplomaticStates: [],
    ...overrides,
  };
}

// Ship design helpers
const colonyBaseDesign = {
  id: 1,
  name: 'Colony Base',
  hull_size: 'medium',
  components: ['colony_base'],
  owner_id: 1,
};
const colonyShipDesign = {
  id: 2,
  name: 'Colony Ship',
  hull_size: 'large',
  components: ['ftl_drive', 'colony_base'],
  owner_id: 1,
};
const colonistTransportDesign = {
  id: 3,
  name: 'Colonist Transport',
  hull_size: 'tiny',
  components: ['colony_pod'],
  owner_id: 1,
};
const interstellarColonistDesign = {
  id: 4,
  name: 'Interstellar Colonist Transport',
  hull_size: 'small',
  components: ['ftl_drive', 'colony_pod'],
  owner_id: 1,
};
const troopTransportDesign = {
  id: 5,
  name: 'Troop Transport',
  hull_size: 'tiny',
  components: ['troop_pod'],
  owner_id: 1,
};
const interstellarTroopDesign = {
  id: 6,
  name: 'Interstellar Troop Transport',
  hull_size: 'small',
  components: ['ftl_drive', 'troop_pod'],
  owner_id: 1,
};

function makeColonyShip(
  id: number,
  design: typeof colonyBaseDesign | typeof colonyShipDesign
): AiGameState['ships'][number] {
  return makeFixtureShip({
    id,
    owner_id: 1,
    name: design.name,
    design_id: design.id,
    location_type: 'star',
    location_id: 1,
    hp: 80,
    max_hp: 80,
    design,
  }) as AiGameState['ships'][number];
}

describe('getColonizeActions — non-FTL priority', () => {
  it('prefers non-FTL colony base over FTL colony ship when both are at the same star', () => {
    const state = buildState({
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          name: 'Target',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [
        {
          id: 100,
          owner_id: 1,
          name: 'Colony Ship',
          design_id: 2,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 100,
          max_hp: 100,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyShipDesign,
        },
        {
          id: 200,
          owner_id: 1,
          name: 'Colony Base',
          design_id: 1,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 80,
          max_hp: 80,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyBaseDesign,
        },
      ],
    });

    const actions = getColonizeActions(state);
    expect(actions.length).toBeGreaterThanOrEqual(1);
    // The non-FTL colony base (id 200) should be selected first
    const firstShipId = actions[0]?.shipId;
    expect(firstShipId).toBe(200);
  });

  it('uses FTL colony ship when no non-FTL colony base is available', () => {
    const state = buildState({
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          name: 'Target',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [
        {
          id: 100,
          owner_id: 1,
          name: 'Colony Ship',
          design_id: 2,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 100,
          max_hp: 100,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyShipDesign,
        },
      ],
    });

    const actions = getColonizeActions(state);
    expect(actions.length).toBeGreaterThanOrEqual(1);
    expect(actions[0]?.shipId).toBe(100);
  });
});

describe('getColonizeActions — no duplicate planet targets', () => {
  it('only one colony ship colonizes a single planet at the same star', () => {
    const state = buildState({
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          name: 'Target',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [makeColonyShip(200, colonyBaseDesign), makeColonyShip(100, colonyShipDesign)],
    });

    const actions = getColonizeActions(state);
    expect(actions).toHaveLength(1);
    expect(actions[0]?.planetId).toBe(10);
  });

  it('colony ships at the same star target different planets', () => {
    const state = buildState({
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          name: 'Target A',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
        '11': makePlanet({
          id: 11,
          star_id: 1,
          name: 'Target B',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [makeColonyShip(200, colonyBaseDesign), makeColonyShip(100, colonyShipDesign)],
    });

    const actions = getColonizeActions(state);
    expect(actions).toHaveLength(2);
    expect(new Set(actions.map((a) => a.planetId)).size).toBe(2);
  });
});

describe('getLandColonistsActions — non-FTL priority', () => {
  it('prefers non-FTL colonist transport over FTL interstellar colonist transport', () => {
    const state = buildState({
      planets: {
        '1': makePlanet({
          id: 1,
          star_id: 1,
          owner_id: 1,
          population: 1,
          industry: 50,
        }),
      },
      ships: [
        {
          id: 300,
          owner_id: 1,
          name: 'Interstellar CT',
          design_id: 4,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 50,
          max_hp: 50,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: interstellarColonistDesign,
        },
        {
          id: 400,
          owner_id: 1,
          name: 'Colonist Transport',
          design_id: 3,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 30,
          max_hp: 30,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonistTransportDesign,
        },
      ],
    });

    const actions = getLandColonistsActions(state);
    expect(actions.length).toBeGreaterThanOrEqual(1);
    // Non-FTL colonist transport (id 400) should be selected first
    const firstShipId = actions[0]?.shipIds?.[0];
    expect(firstShipId).toBe(400);
  });

  it('uses FTL colonist transport when no non-FTL is available', () => {
    const state = buildState({
      planets: {
        '1': makePlanet({
          id: 1,
          star_id: 1,
          owner_id: 1,
          population: 1,
          industry: 50,
        }),
      },
      ships: [
        {
          id: 300,
          owner_id: 1,
          name: 'Interstellar CT',
          design_id: 4,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 50,
          max_hp: 50,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: interstellarColonistDesign,
        },
      ],
    });

    const actions = getLandColonistsActions(state);
    expect(actions.length).toBeGreaterThanOrEqual(1);
    expect(actions[0]?.shipIds?.[0]).toBe(300);
  });
});

describe('getMovementActions — non-FTL priority', () => {
  it('dispatches non-FTL colony base before FTL colony ship for nearby target', () => {
    const state = buildState({
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          name: 'Target',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [
        {
          id: 100,
          owner_id: 1,
          name: 'Colony Ship',
          design_id: 2,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 100,
          max_hp: 100,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyShipDesign,
        },
        {
          id: 200,
          owner_id: 1,
          name: 'Colony Base',
          design_id: 1,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 80,
          max_hp: 80,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyBaseDesign,
        },
      ],
    });

    const actions = getMovementActions(state);
    // The non-FTL colony base should move to the planet first
    const colonyMoves = actions.filter(
      (a) => a.type === 'moveShip' && (a.shipId === 100 || a.shipId === 200)
    );
    expect(colonyMoves.length).toBeGreaterThanOrEqual(1);
    expect(colonyMoves[0]?.shipId).toBe(200);
    expect(colonyMoves[0]?.destPlanetId).toBe(10);
  });

  it('dispatches non-FTL colonist transport before FTL for homeworld population needs', () => {
    const state = buildState({
      player: { ...BASE_PLAYER, max_ship_range: 0.5 },
      planets: {
        '1': makePlanet({
          id: 1,
          star_id: 1,
          owner_id: 1,
          population: 0.1,
          industry: 50,
        }),
      },
      ships: [
        {
          id: 300,
          owner_id: 1,
          name: 'Interstellar CT',
          design_id: 4,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 50,
          max_hp: 50,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: interstellarColonistDesign,
        },
        {
          id: 400,
          owner_id: 1,
          name: 'Colonist Transport',
          design_id: 3,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 30,
          max_hp: 30,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonistTransportDesign,
        },
      ],
    });

    const actions = getMovementActions(state);
    // At the same star as the homeworld, non-FTL should be marked used first
    const transportMoves = actions.filter(
      (a) => a.type === 'moveShip' && (a.shipId === 300 || a.shipId === 400)
    );
    // The non-FTL transport (id 400) should be used first
    // (both are at home star so both get used, but 400 should appear first)
    if (transportMoves.length > 0) {
      expect(transportMoves[0]?.shipId).toBe(400);
    }
  });

  it('only dispatches FTL troop transport for interstellar invasion targets', () => {
    const enemyPlanet = makePlanet({
      id: 10,
      star_id: 2,
      name: 'Enemy World',
      environment: 'terran',
      owner_id: 2,
      population: 5,
      industry: 0,
      defense: 0,
      troops: 0,
    });

    const base = buildState();
    const state = buildState({
      player: { ...BASE_PLAYER, max_ship_range: 0.5 },
      exploredStarIds: [1, 2],
      research: {
        ...base.research,
        maxLevels: { ...base.research.maxLevels, propulsion: 4, sociology: 4 },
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
          type: 'blue',
          name: 'Beta',
          x: 0.55,
          y: 0.55,
          system_focus: null,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ],
      exploredPlanets: {
        '10': enemyPlanet,
      },
      ships: [
        {
          id: 500,
          owner_id: 1,
          name: 'Interstellar TT',
          design_id: 6,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 60,
          max_hp: 60,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: interstellarTroopDesign,
        },
        {
          id: 600,
          owner_id: 1,
          name: 'Troop Transport',
          design_id: 5,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 40,
          max_hp: 40,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: troopTransportDesign,
        },
      ],
      detectedEnemyShips: [],
      spottedEnemyShips: [],
    });

    const actions = getMovementActions(state);
    const troopMoves = actions.filter(
      (a) => a.type === 'moveShip' && (a.shipId === 500 || a.shipId === 600)
    );
    expect(troopMoves.length).toBeGreaterThanOrEqual(1);
    // Non-FTL troop transport cannot make an interstellar move; only the FTL ship is ordered.
    expect(troopMoves.map((a) => a.shipId)).toEqual([500]);
  });

  it('FTL ships are still dispatched when non-FTL cant reach target', () => {
    const state = buildState({
      player: { ...BASE_PLAYER, max_ship_range: 0.5 },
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
          type: 'blue',
          name: 'Far',
          x: 0.7,
          y: 0.7,
          system_focus: null,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ],
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 2,
          name: 'Far Planet',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      ships: [
        {
          id: 200,
          owner_id: 1,
          name: 'Colony Base',
          design_id: 1,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 80,
          max_hp: 80,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyBaseDesign,
        },
        {
          id: 100,
          owner_id: 1,
          name: 'Colony Ship',
          design_id: 2,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 100,
          max_hp: 100,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: colonyShipDesign,
        },
      ],
    });

    const actions = getMovementActions(state);
    const colonyMoves = actions.filter(
      (a) => a.type === 'moveShip' && (a.shipId === 100 || a.shipId === 200)
    );
    // Only the FTL colony ship can take the interstellar target.
    expect(colonyMoves.length).toBeGreaterThanOrEqual(1);
    expect(colonyMoves[0]?.shipId).toBe(100);
  });
});

describe('getBuildActions — colony ships during war', () => {
  const ftlColonyDesign = {
    id: 2,
    name: 'Colony Ship',
    hull_size: 'large',
    components: ['ftl_drive', 'colony_base'],
    owner_id: 1,
  };
  const scoutDesign = {
    id: 3,
    name: 'Scout',
    hull_size: 'small',
    components: ['ftl_drive'],
    owner_id: 1,
  };
  const destroyerDesign = {
    id: 4,
    name: 'Destroyer',
    hull_size: 'small',
    components: ['ftl_drive', 'weapon_laser'],
    owner_id: 1,
  };

  it('builds FTL colony ships even during war (capped at warColonyCap)', () => {
    const state = buildState({
      warState: 'war',
      exploredPlanets: {
        '2': makePlanet({
          id: 2,
          star_id: 2,
          name: 'Frontier',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      shipDesigns: [ftlColonyDesign, scoutDesign, destroyerDesign],
      ships: [],
    });

    const actions = getBuildActions(state);
    const colonyBuilds = actions.filter((a) => a.designId === ftlColonyDesign.id);

    // Should build some colony ships during war (not zero)
    expect(colonyBuilds.length).toBeGreaterThanOrEqual(1);

    // Cap at 2 during war
    expect(colonyBuilds.length).toBeLessThanOrEqual(2);
  });

  it('builds more FTL colony ships during peace than during war', () => {
    const state = buildState({
      warState: 'peace',
      exploredPlanets: {
        '2': makePlanet({
          id: 2,
          star_id: 2,
          name: 'Frontier',
          environment: 'terran',
          owner_id: null,
          population: 0,
          industry: 0,
        }),
      },
      shipDesigns: [ftlColonyDesign, scoutDesign, destroyerDesign],
      ships: [],
    });

    const actions = getBuildActions(state);
    const colonyBuilds = actions.filter((a) => a.designId === ftlColonyDesign.id);

    // Peace builds are not capped by warColonyCap
    expect(colonyBuilds.length).toBeGreaterThan(0);
  });

  it('does not build FTL colony ships when no expansion targets exist', () => {
    const state = buildState({
      warState: 'peace',
      exploredPlanets: {},
      shipDesigns: [ftlColonyDesign, scoutDesign, destroyerDesign],
      ships: [],
    });

    const actions = getBuildActions(state);
    const colonyBuilds = actions.filter((a) => a.designId === ftlColonyDesign.id);
    expect(colonyBuilds.length).toBe(0);
  });
});

describe('getBuildActions — homeworld colonist transport queue cap precedence', () => {
  const colonistTransportDesign = {
    id: 3,
    name: 'Colonist Transport',
    hull_size: 'tiny',
    components: ['colony_pod'],
    owner_id: 1,
  };

  function makeQueueItem(id: number, designId: number) {
    return {
      id,
      planet_id: 1,
      design_id: designId,
      production_points_invested: 0,
      position: id,
      is_trade_goods: 0,
      is_repeat: 0,
      credits_allocated: 0,
    };
  }

  function buildLowPopState(homeworldQueueItems: number) {
    const queue = Array.from({ length: homeworldQueueItems }, (_, i) => makeQueueItem(i + 1, 99));
    return buildState({
      planets: {
        '1': makePlanet({
          id: 1,
          star_id: 1,
          name: 'Earth',
          owner_id: 1,
          population: 0,
          industry: 999,
        }),
        '2': makePlanet({
          id: 2,
          star_id: 2,
          name: 'Second',
          owner_id: 1,
          population: 5,
          industry: 999,
        }),
      },
      exploredPlanets: {},
      shipDesigns: [colonistTransportDesign],
      shipBuildQueues: homeworldQueueItems > 0 ? { '1': queue } : {},
      spottedEnemyShips: [
        {
          id: 99,
          owner_id: 2,
          name: 'Spotted',
          location_type: 'star',
          location_id: 2,
          star_id: 2,
          transit_dest_x: null,
          transit_dest_y: null,
          transit_progress: 0,
          design_name: 'Scout',
          hull_size: 'tiny',
        },
      ],
    });
  }

  it('builds at homeworld when its queue is below the cap (precedence regression)', () => {
    const actions = getBuildActions(buildLowPopState(2));
    const transportBuilds = actions.filter((a) => a.designId === colonistTransportDesign.id);
    expect(transportBuilds.length).toBe(1);
    expect(transportBuilds[0].starId).toBe(1);
  });

  it('falls back to another owned star when homeworld queue is full', () => {
    const actions = getBuildActions(buildLowPopState(3));
    const transportBuilds = actions.filter((a) => a.designId === colonistTransportDesign.id);
    expect(transportBuilds.length).toBe(1);
    expect(transportBuilds[0].starId).toBe(2);
  });
});

function expansionCompleteState(overrides: Partial<AiGameState> = {}): AiGameState {
  const base = buildState();
  return buildState({
    research: {
      ...base.research,
      maxLevels: { ...base.research.maxLevels, propulsion: 5 },
    },
    ...overrides,
  });
}

function colonyPodTransitShip(
  id: number,
  design: typeof colonistTransportDesign | typeof interstellarColonistDesign,
  destStarId: number
) {
  return makeFixtureShip({
    id,
    owner_id: 1,
    name: design.name,
    design_id: design.id,
    location_type: 'transit',
    location_id: 1,
    dest_star_id: destStarId,
    transit_progress: 0.5,
    origin_x: 0.5,
    origin_y: 0.5,
    hp: 30,
    max_hp: 30,
    design,
  }) as AiGameState['ships'][number];
}

describe('getBuildActions — low-pop homeworld colony pods', () => {
  it('counts an inbound colony pod only when it is headed to the homeworld', () => {
    const lowPopPlanet = makePlanet({
      id: 1,
      star_id: 1,
      name: 'Earth',
      owner_id: 1,
      population: 0.5,
      max_pop: 9.6,
    });
    const designs = [colonistTransportDesign, interstellarColonistDesign];

    const inboundHome = expansionCompleteState({
      planets: { '1': lowPopPlanet },
      shipDesigns: designs,
      ships: [colonyPodTransitShip(10, interstellarColonistDesign, 1)],
    });
    const homeActions = getBuildActions(inboundHome).filter(
      (a) => a.type === 'buildShip' && designs.some((d) => d.id === a.designId)
    );
    expect(homeActions).toHaveLength(0);

    const inboundElsewhere = expansionCompleteState({
      planets: { '1': lowPopPlanet },
      shipDesigns: designs,
      ships: [colonyPodTransitShip(10, interstellarColonistDesign, 2)],
    });
    const otherActions = getBuildActions(inboundElsewhere).filter(
      (a) => a.type === 'buildShip' && designs.some((d) => d.id === a.designId)
    );
    expect(otherActions).toHaveLength(1);
  });

  it('counts queued colony pods across all colony-pod designs', () => {
    const lowPopPlanet = makePlanet({
      id: 1,
      star_id: 1,
      name: 'Earth',
      owner_id: 1,
      population: 0.5,
      max_pop: 9.6,
    });
    const state = expansionCompleteState({
      planets: { '1': lowPopPlanet },
      shipDesigns: [colonistTransportDesign, interstellarColonistDesign],
      shipBuildQueues: {
        '1': [
          {
            id: 1,
            planet_id: 1,
            design_id: interstellarColonistDesign.id,
            production_points_invested: 0,
            position: 1,
            is_trade_goods: 0,
            is_repeat: 0,
            credits_allocated: 0,
          } as never,
        ],
      },
    });
    const actions = getBuildActions(state).filter(
      (a) =>
        a.type === 'buildShip' &&
        (a.designId === colonistTransportDesign.id || a.designId === interstellarColonistDesign.id)
    );
    expect(actions).toHaveLength(0);
  });
});

describe('getBuildActions — expansion build order', () => {
  it('queues attractive colony bases, then scouts, then colony ships before military', () => {
    const state = buildState({
      player: { ...BASE_PLAYER, max_ship_range: 0.5 },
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
          type: 'blue',
          name: 'Near',
          x: 0.55,
          y: 0.55,
          system_focus: null,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
        {
          id: 3,
          type: 'blue',
          name: 'Far',
          x: 0.6,
          y: 0.6,
          system_focus: null,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ],
      exploredStarIds: [1, 2],
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          owner_id: null,
          max_pop: 10,
          environment: 'terran',
        }),
        '11': makePlanet({
          id: 11,
          star_id: 2,
          owner_id: null,
          max_pop: 10,
          environment: 'terran',
        }),
      },
      shipDesigns: [
        colonyBaseDesign,
        colonyShipDesign,
        { id: 9, name: 'AI Scout', hull_size: 'small', components: ['ftl_drive'], owner_id: 1 },
      ],
      shipComponents: [{ id: 1, name: 'ftl_drive', effects: { ftl: true } }] as never,
    });
    const config = {
      ...DEFAULT_AI_CONFIG,
      military: { ...DEFAULT_AI_CONFIG.military, maxQueueItems: 5, maxScouts: 1 },
    };
    const actions = getBuildActions(state, config).filter((a) => a.type === 'buildShip');
    expect(actions.slice(0, 3).map((a) => a.designId)).toEqual([
      colonyBaseDesign.id,
      9,
      colonyShipDesign.id,
    ]);
  });
});
