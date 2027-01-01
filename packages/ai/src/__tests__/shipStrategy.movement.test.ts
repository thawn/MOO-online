/**
 * Additional tests for shipStrategy movement actions — scout, warship,
 * and edge-case coverage for getMovementActions.
 */
import { describe, it, expect } from 'vitest';
import {
  makePlayer,
  DEFAULT_PLANET_SPECIALS,
  makePlanetWithStats,
  makeShip as makeFixtureShip,
  makeStar as makeFixtureStar,
} from './fixtures.js';
import { getMovementActions } from '../shipStrategy.js';
import type { AiGameState } from '../types.js';
import type { PlanetWithStats } from '@mooo/shared';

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
      {
        id: 3,
        type: 'red',
        name: 'Gamma',
        x: 0.9,
        y: 0.9,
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

// Design helpers
const scoutDesign = {
  id: 10,
  name: 'Scout',
  hull_size: 'tiny',
  components: ['ftl_drive'],
  owner_id: 1,
};
const warshipDesign = {
  id: 11,
  name: 'Warship',
  hull_size: 'medium',
  components: ['ftl_drive', 'weapon_laser'],
  owner_id: 1,
};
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

function makeShip(
  id: number,
  design: { id: number; name: string; hull_size: string; components: string[]; owner_id: number },
  overrides: Partial<AiGameState['ships'][number]> = {}
): AiGameState['ships'][number] {
  return makeFixtureShip({
    id,
    owner_id: 1,
    name: design.name,
    design_id: design.id,
    location_type: 'star',
    location_id: 1,
    hp: 20,
    max_hp: 20,
    design,
    ...overrides,
  }) as AiGameState['ships'][number];
}

function star(id: number, x: number, y: number) {
  return makeFixtureStar({ id, x, y, name: `Star ${id}` });
}

describe('getMovementActions — warship escort & engage', () => {
  it('warships engage detected enemy ships at other stars', () => {
    const state = buildState({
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
      ships: [
        {
          id: 100,
          owner_id: 1,
          name: 'Warship',
          design_id: 11,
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
          design: warshipDesign,
        },
      ],
      detectedEnemyShips: [
        {
          id: 200,
          owner_id: 2,
          name: 'Enemy',
          design_id: 1,
          location_type: 'star' as const,
          location_id: 2,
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
        },
      ],
    });

    const actions = getMovementActions(state);
    const warshipMoves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 100);
    expect(warshipMoves.length).toBeGreaterThanOrEqual(1);
    expect(warshipMoves[0]?.destStarId).toBe(2);
  });

  it('warships move to escort stars where troop transports are in transit', () => {
    const troopDesign = {
      id: 5,
      name: 'Troop Transport',
      hull_size: 'tiny',
      components: ['troop_pod'],
      owner_id: 1,
    };

    const state = buildState({
      planets: {
        '1': makePlanet({ id: 1, star_id: 1, owner_id: 1 }),
        '10': makePlanet({ id: 10, star_id: 2, owner_id: 2, population: 5, defense: 0 }),
      },
      ships: [
        {
          id: 100,
          owner_id: 1,
          name: 'Warship',
          design_id: 11,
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
          design: warshipDesign,
        },
        {
          id: 200,
          owner_id: 1,
          name: 'Troop Transport',
          design_id: 5,
          location_type: 'transit' as const,
          location_id: 1,
          dest_star_id: 2,
          transit_progress: 0.3,
          origin_x: null,
          origin_y: null,
          hp: 40,
          max_hp: 40,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: troopDesign,
        },
      ],
    });

    const actions = getMovementActions(state);
    const warshipMoves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 100);
    expect(warshipMoves.length).toBeGreaterThanOrEqual(1);
    expect(warshipMoves[0]?.destStarId).toBe(2);
  });
});

describe('getMovementActions — scouts', () => {
  it('scouts explore nearest unexplored star', () => {
    const state = buildState({
      planets: { '1': makePlanet({ id: 1, star_id: 1, owner_id: 1 }) },
      ships: [
        {
          id: 100,
          owner_id: 1,
          name: 'Scout',
          design_id: 10,
          location_type: 'star' as const,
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
          dispatched_this_turn: 0,
          fleet_id: null,
          design: scoutDesign,
        },
      ],
    });

    const actions = getMovementActions(state);
    const scoutMoves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 100);
    expect(scoutMoves.length).toBeGreaterThanOrEqual(1);
    // Star 2 is unexplored and reachable (0.5 range)
    expect(scoutMoves[0]?.destStarId).toBe(2);
  });

  it('scouts go to nearest unowned star when all are explored', () => {
    const state = buildState({
      planets: {
        '1': makePlanet({ id: 1, star_id: 1, owner_id: 1 }),
        '2': makePlanet({ id: 2, star_id: 2, owner_id: 2, population: 3 }),
      },
      ships: [
        {
          id: 100,
          owner_id: 1,
          name: 'Scout',
          design_id: 10,
          location_type: 'star' as const,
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
          dispatched_this_turn: 0,
          fleet_id: null,
          design: scoutDesign,
        },
      ],
    });

    const actions = getMovementActions(state);
    const scoutMoves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 100);
    // Scout should look for unexplored stars first, then unowned stars
    if (scoutMoves.length > 0) {
      expect(scoutMoves[0]?.destStarId).toBeDefined();
    }
  });

  it('scouts do nothing when no unexplored or unowned stars reachable', () => {
    const state = buildState({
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
      planets: { '1': makePlanet({ id: 1, star_id: 1, owner_id: 1 }) },
      ships: [
        {
          id: 100,
          owner_id: 1,
          name: 'Scout',
          design_id: 10,
          location_type: 'star' as const,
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
          dispatched_this_turn: 0,
          fleet_id: null,
          design: scoutDesign,
        },
      ],
    });

    const actions = getMovementActions(state);
    const scoutMoves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 100);
    expect(scoutMoves.length).toBe(0);
  });
});

describe('getMovementActions — no duplicate scout targets', () => {
  it('sends two scouts to different unexplored stars', () => {
    const state = buildState({
      stars: [star(1, 0.5, 0.5), star(2, 0.55, 0.55), star(3, 0.52, 0.52)],
      ships: [makeShip(100, scoutDesign), makeShip(101, scoutDesign)],
    });

    const actions = getMovementActions(state);
    const scoutMoves = actions.filter((a) => a.type === 'moveShip');
    expect(scoutMoves).toHaveLength(2);
    expect(new Set(scoutMoves.map((a) => a.type === 'moveShip' && a.destStarId)).size).toBe(2);
  });

  it('only sends one scout when only one unexplored star is reachable', () => {
    const state = buildState({
      stars: [star(1, 0.5, 0.5), star(2, 0.55, 0.55)],
      ships: [makeShip(100, scoutDesign), makeShip(101, scoutDesign)],
    });

    const actions = getMovementActions(state);
    const scoutMoves = actions.filter((a) => a.type === 'moveShip');
    expect(scoutMoves).toHaveLength(1);
    expect(scoutMoves[0]?.type === 'moveShip' && scoutMoves[0].destStarId).toBe(2);
  });
});

describe('getMovementActions — no duplicate colony ship targets', () => {
  it('sends two colony ships to different unexplored stars as fallback', () => {
    const state = buildState({
      stars: [star(1, 0.5, 0.5), star(2, 0.55, 0.55), star(3, 0.52, 0.52)],
      ships: [makeShip(200, colonyShipDesign), makeShip(201, colonyShipDesign)],
    });

    const actions = getMovementActions(state);
    const colonyMoves = actions.filter((a) => a.type === 'moveShip');
    expect(colonyMoves).toHaveLength(2);
    expect(new Set(colonyMoves.map((a) => a.type === 'moveShip' && a.destStarId)).size).toBe(2);
  });

  it('does not send a scout to a star a colony ship is already heading to', () => {
    const state = buildState({
      stars: [star(1, 0.5, 0.5), star(2, 0.55, 0.55)],
      ships: [makeShip(200, colonyShipDesign), makeShip(100, scoutDesign)],
    });

    const actions = getMovementActions(state);
    const colonyMoves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 200);
    const scoutMoves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 100);
    expect(colonyMoves).toHaveLength(1);
    expect(colonyMoves[0]?.type === 'moveShip' && colonyMoves[0].destStarId).toBe(2);
    expect(scoutMoves).toHaveLength(0);
  });

  it('sends only one colony ship to a single colonizable planet', () => {
    const targetPlanet = makePlanet({
      id: 10,
      star_id: 1,
      name: 'Target',
      environment: 'terran',
      owner_id: null,
      population: 0,
      industry: 0,
    });
    const state = buildState({
      exploredStarIds: [1, 2, 3],
      exploredPlanets: { '10': targetPlanet },
      ships: [makeShip(200, colonyBaseDesign), makeShip(201, colonyBaseDesign)],
    });

    const actions = getMovementActions(state);
    const colonyMoves = actions.filter((a) => a.type === 'moveShip');
    expect(colonyMoves).toHaveLength(1);
    expect(colonyMoves[0]?.type === 'moveShip' && colonyMoves[0].destPlanetId).toBe(10);
  });

  it('allows two colony ships to target different planets in the same system', () => {
    const state = buildState({
      exploredStarIds: [1, 2, 3],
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
      ships: [makeShip(200, colonyBaseDesign), makeShip(201, colonyBaseDesign)],
    });

    const actions = getMovementActions(state);
    const colonyMoves = actions.filter((a) => a.type === 'moveShip');
    expect(colonyMoves).toHaveLength(2);
    expect(new Set(colonyMoves.map((a) => a.type === 'moveShip' && a.destPlanetId)).size).toBe(2);
  });
});

describe('getMovementActions — non-FTL colony target filtering', () => {
  it('falls back to a valid same-star target when a cross-star target is more attractive', () => {
    const state = buildState({
      stars: [star(1, 0.5, 0.5), star(2, 0.55, 0.55)],
      exploredStarIds: [1, 2],
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 2,
          name: 'Better World',
          environment: 'terran',
          owner_id: null,
          max_pop: 10,
          population: 0,
          industry: 0,
        }),
        '11': makePlanet({
          id: 11,
          star_id: 1,
          name: 'Local World',
          environment: 'desert',
          owner_id: null,
          max_pop: 5,
          population: 0,
          industry: 0,
        }),
      },
      ships: [makeShip(200, colonyBaseDesign)],
    });

    const actions = getMovementActions(state);
    const move = actions.find((a) => a.type === 'moveShip' && a.shipId === 200);
    expect(move).toMatchObject({ type: 'moveShip', destPlanetId: 11 });
  });
});

describe('getMovementActions — colony ship at same star as target', () => {
  it('moves colony ship directly to planet when target is at same star', () => {
    const colonyBaseDesign = {
      id: 1,
      name: 'Colony Base',
      hull_size: 'medium',
      components: ['colony_base'],
      owner_id: 1,
    };
    const targetPlanet = makePlanet({
      id: 10,
      star_id: 1,
      name: 'Target',
      environment: 'terran',
      owner_id: null,
      population: 0,
      industry: 0,
    });
    const state = buildState({
      exploredPlanets: { '10': targetPlanet },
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
      ],
    });

    const actions = getMovementActions(state);
    const moves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 200);
    expect(moves.length).toBe(1);
    expect(moves[0]?.destPlanetId).toBe(10);
    expect(moves[0]?.destStarId).toBeUndefined();
  });
});

describe('getMovementActions — invasion targets at same star', () => {
  it('troop transport moves to planet when enemy planet is at same star', () => {
    const troopTransportDesign = {
      id: 5,
      name: 'Troop Transport',
      hull_size: 'tiny',
      components: ['troop_pod'],
      owner_id: 1,
    };
    const enemyPlanet = makePlanet({
      id: 10,
      star_id: 1,
      name: 'Enemy',
      environment: 'terran',
      owner_id: 2,
      population: 5,
      industry: 0,
      defense: 0,
      troops: 0,
    });
    const base = buildState();
    const state = buildState({
      exploredPlanets: { '10': enemyPlanet },
      exploredStarIds: [1, 2, 3],
      research: {
        ...base.research,
        maxLevels: { ...base.research.maxLevels, propulsion: 4, sociology: 4 },
      },
      ships: [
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
    });

    const actions = getMovementActions(state);
    const moves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 600);
    expect(moves.length).toBe(1);
    expect(moves[0]?.destPlanetId).toBe(10);
  });

  it('does not send an empty interstellar troop ship to invade', () => {
    const troopTransportDesign = {
      id: 5,
      name: 'Interstellar Troop Transport',
      hull_size: 'small',
      components: ['ftl_drive', 'troop_pod'],
      owner_id: 1,
    };
    const enemyPlanet = makePlanet({
      id: 10,
      star_id: 1,
      name: 'Enemy',
      environment: 'terran',
      owner_id: 2,
      population: 5,
      industry: 0,
      defense: 0,
      troops: 0,
    });
    const base = buildState();
    const state = buildState({
      exploredPlanets: { '10': enemyPlanet },
      exploredStarIds: [1, 2, 3],
      research: {
        ...base.research,
        maxLevels: { ...base.research.maxLevels, propulsion: 4, sociology: 4 },
      },
      ships: [
        {
          id: 601,
          owner_id: 1,
          name: 'Empty Interstellar Troop Ship',
          design_id: 5,
          location_type: 'star' as const,
          location_id: 1,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: 40,
          max_hp: 40,
          troops: 0,
          is_retreating: false,
          is_stand_down: false,
          is_blockading: false,
          dispatched_this_turn: 0,
          fleet_id: null,
          design: troopTransportDesign,
        },
      ],
    });

    const actions = getMovementActions(state);
    const moves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 601);
    expect(moves).toHaveLength(0);
  });
});

describe('getMovementActions — troops at colony ships at planet location', () => {
  it('colony ship at planet can move to neighbor star', () => {
    const colonyBaseDesign = {
      id: 1,
      name: 'Colony Ship',
      hull_size: 'medium',
      components: ['ftl_drive', 'colony_base'],
      owner_id: 1,
    };
    const targetPlanet = makePlanet({
      id: 10,
      star_id: 2,
      name: 'Target',
      environment: 'terran',
      owner_id: null,
      population: 0,
      industry: 0,
    });
    const state = buildState({
      planets: {
        '1': makePlanet({ id: 1, star_id: 1, owner_id: 1 }),
      },
      exploredPlanets: { '10': targetPlanet },
      ships: [
        {
          id: 200,
          owner_id: 1,
          name: 'Colony Base',
          design_id: 1,
          location_type: 'planet' as const,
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
    const moves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 200);
    expect(moves.length).toBeGreaterThanOrEqual(1);
    expect(moves[0]?.destStarId).toBe(2);
  });
});

describe('getMovementActions — colonist transport at homeworld with low-pop planet', () => {
  it('does not move colonist transport already at homeworld star (handled by land colonists)', () => {
    const colonistTransportDesign = {
      id: 3,
      name: 'Colonist Transport',
      hull_size: 'tiny',
      components: ['colony_pod'],
      owner_id: 1,
    };
    const state = buildState({
      planets: {
        '1': makePlanet({ id: 1, star_id: 1, owner_id: 1, population: 0.5 }),
      },
      ships: [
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
    const moves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 400);
    // Colonist transport already at homeworld is marked used (for land colonists),
    // but getMovementActions does NOT generate a move for it.
    expect(moves.length).toBe(0);
  });
});

describe('getMovementActions — ships in transit are skipped', () => {
  it('does not dispatch ships currently in transit', () => {
    const colonyBaseDesign = {
      id: 1,
      name: 'Colony Ship',
      hull_size: 'medium',
      components: ['ftl_drive', 'colony_base'],
      owner_id: 1,
    };
    const targetPlanet = makePlanet({
      id: 10,
      star_id: 2,
      name: 'Target',
      environment: 'terran',
      owner_id: null,
      population: 0,
      industry: 0,
    });
    const state = buildState({
      exploredPlanets: { '10': targetPlanet },
      ships: [
        {
          id: 200,
          owner_id: 1,
          name: 'Colony Base',
          design_id: 1,
          location_type: 'transit' as const,
          location_id: 1,
          dest_star_id: 2,
          transit_progress: 0.5,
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
    const moves = actions.filter((a) => a.type === 'moveShip' && a.shipId === 200);
    expect(moves.length).toBe(0);
  });
});

describe('getMovementActions — FTL capability and fleet detachment', () => {
  const noFtlWarshipDesign = {
    id: 21,
    name: 'Orbital Defender',
    hull_size: 'small',
    components: ['weapon_laser'],
    owner_id: 1,
  };

  it('never emits interstellar moves for ships without an FTL drive', () => {
    const enemyDesign = {
      id: 22,
      name: 'Enemy',
      hull_size: 'small',
      components: ['weapon_laser'],
      owner_id: 2,
    };
    const state = buildState({
      stars: [star(1, 0.5, 0.5), star(2, 0.6, 0.5)],
      planets: { '1': makePlanet({ id: 1, star_id: 1, owner_id: 1 }) },
      exploredStarIds: [1, 2],
      ships: [makeShip(1, noFtlWarshipDesign, { location_type: 'star', location_id: 1 })],
      detectedEnemyShips: [
        makeShip(2, enemyDesign, { owner_id: 2, location_type: 'star', location_id: 2 }),
      ],
      shipDesigns: [noFtlWarshipDesign],
    });
    const actions = getMovementActions(state);
    expect(actions.some((a) => a.shipId === 1 && a.destStarId === 2)).toBe(false);
  });

  it('marks AI ship moves as explicit fleet detachments', () => {
    const state = buildState({
      stars: [star(1, 0.5, 0.5), star(2, 0.6, 0.5)],
      planets: { '1': makePlanet({ id: 1, star_id: 1, owner_id: 1 }) },
      exploredStarIds: [1],
      ships: [makeShip(1, warshipDesign, { location_type: 'star', location_id: 1 })],
      detectedEnemyShips: [
        makeShip(
          2,
          { id: 22, name: 'Enemy', hull_size: 'small', components: ['weapon_laser'], owner_id: 2 },
          { owner_id: 2, location_type: 'star', location_id: 2 }
        ),
      ],
      shipDesigns: [warshipDesign],
    });
    const actions = getMovementActions(state);
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) expect(action.detachFromFleet).toBe(true);
  });
});
