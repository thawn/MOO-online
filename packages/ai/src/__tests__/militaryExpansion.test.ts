import { describe, it, expect } from 'vitest';
import {
  makePlayer,
  makePlanetWithStats,
  makeStar as makeFixtureStar,
  makeShip as makeFixtureShip,
} from './fixtures.js';
import type { PlanetWithStats, Ship, Star } from '@mooo/shared';
import type { AiGameState } from '../types.js';
import { DEFAULT_AI_CONFIG, resolveAiConfig } from '../config.js';
import { countArmedShips } from '../military.js';
import {
  estimateOwnMilitaryStrength,
  estimateOwnOffensiveFleetPower,
  estimateVisibleEnemyMilitary,
  estimateVisibleEnemyMilitaryByOpponent,
  estimateVisibleOffensiveFleetByOpponent,
  getDesiredWarshipCount,
  getStrongestVisibleOpponentOffensivePower,
  countQueuedWarships,
} from '../scoring.js';
import {
  getReachableAttractiveColonyTargets,
  hasReachableAttractiveColony,
  hasRequiredRangeTech,
  hasScoutCapability,
  isInitialExpansionComplete,
} from '../expansion.js';
import { hasHostileContact } from '../treaties.js';
import { getBuildActions, getCreateDesignActions, getMovementActions } from '../shipStrategy.js';
import { optimizePlanetSliders } from '../planetStrategy.js';
import {
  getOffensiveOpponentIds,
  getOffensiveWarDeclarationActions,
  getTreatyBreakTargets,
} from '../treaties.js';

const PLAYER = makePlayer({
  turn: 20,
});

const SPECIALS = [
  { special: 'rich', bonus_factor: 2, applied_to: 'gdp' as const, description: '' },
  { special: 'inspiring', bonus_factor: 2, applied_to: 'research' as const, description: '' },
];

const FTL_COMPONENT = {
  id: 1,
  name: 'ftl_drive',
  slot_cost: 2,
  production_cost: 100,
  min_hull_size: 'small',
  effects: { ftl: true },
  tech_name: null,
};

const WEAPON_COMPONENT = {
  id: 2,
  name: 'weapon_laser',
  slot_cost: 1,
  production_cost: 30,
  min_hull_size: 'small',
  effects: { attack: 10 },
  tech_name: null,
};

function makePlanet(overrides: Partial<PlanetWithStats> = {}): PlanetWithStats {
  return makePlanetWithStats({ industry: 96, ...overrides }, PLAYER, SPECIALS);
}

function makeStar(id: number, x: number, y = 0): Star {
  return makeFixtureStar({ id, x, y, name: `Star ${id}` });
}

function makeShip(
  id: number,
  designId: number,
  components: string[],
  overrides: Partial<Ship> & { design?: unknown } = {}
): Ship {
  return makeFixtureShip({
    id,
    name: `Ship ${id}`,
    design_id: designId,
    location_type: 'star',
    location_id: 1,
    hp: 50,
    max_hp: 50,
    ...overrides,
    design: {
      id: designId,
      name: `Design ${designId}`,
      hull_size: 'small',
      components,
      owner_id: 1,
    },
  });
}

function makeEnemyShip(id: number, ownerId: number, starId: number, armed = true): Ship {
  return {
    ...makeShip(id, 90 + id, armed ? ['ftl_drive', 'weapon_laser'] : ['ftl_drive'], {
      owner_id: ownerId,
      location_type: 'star',
      location_id: starId,
    }),
  };
}

function buildState(overrides: Partial<AiGameState> = {}): AiGameState {
  const base: AiGameState = {
    turn: 20,
    player: PLAYER,
    opponents: {},
    stars: [makeStar(1, 0), makeStar(2, 0.1)],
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
    planetSpecials: SPECIALS,
    starTypes: [],
    warState: 'peace',
    battleResults: [],
    lastTurnPlanetsLost: 0,
    diplomaticStates: [],
  };
  const merged = { ...base, ...overrides };
  if (overrides.research) {
    merged.research = { ...base.research, ...overrides.research };
    if (overrides.research.maxLevels) {
      merged.research.maxLevels = { ...base.research.maxLevels, ...overrides.research.maxLevels };
    }
  }
  return merged;
}

function withRangeTech(state: AiGameState, level = 4): AiGameState {
  return {
    ...state,
    research: {
      ...state.research,
      maxLevels: { ...state.research.maxLevels, propulsion: level },
    },
  };
}

describe('armed ship capability consistency', () => {
  it('uses the same config-aware capability for own and enemy counts with partial configs', () => {
    const partialConfigs = [{ id: 1, name: 'ftl_drive', effects: { ftl: true } }] as never;
    const unknownWeaponShip = makeShip(1, 1, ['weapon_laser'], { owner_id: 1 });
    expect(countArmedShips([unknownWeaponShip], partialConfigs)).toBe(0);
    const state = buildState({
      player: { ...PLAYER, id: 1 },
      ships: [unknownWeaponShip],
      detectedEnemyShips: [makeEnemyShip(2, 2, 1, true)],
      shipComponents: partialConfigs,
    });
    expect(estimateOwnOffensiveFleetPower(state)).toBe(0);
    expect(estimateVisibleEnemyMilitaryByOpponent(state).get(2) ?? 0).toBe(0);
  });
});

function queueItem(id: number, designId: number) {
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

const SCOUT_DESIGN = {
  id: 10,
  name: 'AI Scout',
  hull_size: 'small',
  components: ['ftl_drive'],
  owner_id: 1,
};
const FIGHTER_DESIGN = {
  id: 11,
  name: 'AI Fighter',
  hull_size: 'small',
  components: ['ftl_drive', 'weapon_laser'],
  owner_id: 1,
};
const FIGHTER_DESIGN_2 = {
  id: 12,
  name: 'AI Fighter II',
  hull_size: 'small',
  components: ['ftl_drive', 'weapon_laser', 'weapon_laser'],
  owner_id: 1,
};
const COLONY_SHIP_DESIGN = {
  id: 13,
  name: 'AI Colony Ship',
  hull_size: 'large',
  components: ['ftl_drive', 'colony_base'],
  owner_id: 1,
};
const COLONY_BASE_DESIGN = {
  id: 14,
  name: 'AI Colony Base',
  hull_size: 'medium',
  components: ['colony_base'],
  owner_id: 1,
};
const TROOP_DESIGN = {
  id: 15,
  name: 'AI Troop Transport',
  hull_size: 'small',
  components: ['ftl_drive', 'troop_pod'],
  owner_id: 1,
};

describe('expansion completion', () => {
  it('stays incomplete without the required range technology even with no reachable stars', () => {
    const state = buildState({
      stars: [makeStar(1, 0)],
      exploredStarIds: [1],
      player: { ...PLAYER, max_ship_range: 0.05 },
    });
    expect(hasRequiredRangeTech(state)).toBe(false);
    expect(isInitialExpansionComplete(state)).toBe(false);
  });

  it('accepts Quantum Fuel Cells by name or higher propulsion level', () => {
    const byName = buildState({
      research: { ...buildState().research, researchedTechNames: ['Quantum Fuel Cells'] },
    });
    expect(hasRequiredRangeTech(byName)).toBe(true);
    expect(isInitialExpansionComplete(byName)).toBe(true);

    const byLevel = withRangeTech(buildState(), 5);
    expect(hasRequiredRangeTech(byLevel)).toBe(true);
    expect(isInitialExpansionComplete(byLevel)).toBe(true);
  });

  it('is blocked by a reachable unexplored star and empty explored stars do not block', () => {
    const unexplored = withRangeTech(
      buildState({
        exploredStarIds: [1],
        shipComponents: [FTL_COMPONENT],
      })
    );
    expect(isInitialExpansionComplete(unexplored)).toBe(false);

    const explored = withRangeTech(buildState({ exploredStarIds: [1, 2] }));
    expect(isInitialExpansionComplete(explored)).toBe(true);
  });

  it('is blocked by an attractive reachable colony but not by a marginal one', () => {
    const attractivePlanet = makePlanet({
      id: 10,
      star_id: 2,
      owner_id: null,
      max_pop: 10,
      environment: 'terran',
    });
    const attractive = withRangeTech(buildState({ exploredPlanets: { '10': attractivePlanet } }));
    expect(hasReachableAttractiveColony(attractive)).toBe(true);
    expect(isInitialExpansionComplete(attractive)).toBe(false);

    const marginalPlanet = makePlanet({
      id: 11,
      star_id: 2,
      owner_id: null,
      max_pop: 5,
      environment: 'desert',
    });
    const marginal = withRangeTech(buildState({ exploredPlanets: { '11': marginalPlanet } }));
    expect(getReachableAttractiveColonyTargets(marginal)).toHaveLength(0);
    expect(isInitialExpansionComplete(marginal)).toBe(true);
  });

  it('keeps expansion incomplete when range tech unlocks new reachable stars', () => {
    const nearUnlocked = withRangeTech(
      buildState({
        stars: [makeStar(1, 0), makeStar(2, 0.9)],
        exploredStarIds: [1],
        player: { ...PLAYER, max_ship_range: 0.1 },
        shipComponents: [FTL_COMPONENT],
      })
    );
    expect(isInitialExpansionComplete(nearUnlocked)).toBe(true);

    const expanded = {
      ...nearUnlocked,
      player: { ...PLAYER, max_ship_range: 1.0 },
    };
    expect(isInitialExpansionComplete(expanded)).toBe(false);
  });

  it('falls back when scouting is impossible', () => {
    const state = withRangeTech(
      buildState({
        exploredStarIds: [1],
        shipDesigns: [FIGHTER_DESIGN],
        shipComponents: [],
      })
    );
    expect(hasScoutCapability(state)).toBe(false);
    expect(isInitialExpansionComplete(state)).toBe(true);
  });
});

describe('scout maintenance', () => {
  it('builds scouts despite needsExpansion even below max industry', () => {
    const state = buildState({
      turn: 3,
      planets: { '1': makePlanet({ industry: 20 }) },
      exploredPlanets: {
        '20': makePlanet({ id: 20, star_id: 1, owner_id: null, max_pop: 10 }),
      },
      exploredStarIds: [1],
      shipDesigns: [SCOUT_DESIGN, COLONY_SHIP_DESIGN],
    });
    const builds = getBuildActions(state).filter(
      (a) => a.type === 'buildShip' && a.designId === SCOUT_DESIGN.id
    );
    expect(builds.length).toBeGreaterThan(0);
  });

  it('replaces lost scouts late game while unexplored stars remain', () => {
    const state = buildState({
      turn: 50,
      exploredStarIds: [1],
      shipDesigns: [SCOUT_DESIGN],
    });
    const builds = getBuildActions(state).filter(
      (a) => a.type === 'buildShip' && a.designId === SCOUT_DESIGN.id
    );
    expect(builds.length).toBeGreaterThan(0);
  });

  it('counts transit and queued scouts but not colony or troop transports', () => {
    const transitScout = makeShip(1, SCOUT_DESIGN.id, ['ftl_drive'], {
      location_type: 'transit',
    });
    const queuedScout = buildState({
      exploredStarIds: [1],
      shipDesigns: [SCOUT_DESIGN],
      ships: [transitScout],
      shipBuildQueues: { '1': [queueItem(1, SCOUT_DESIGN.id)] },
    });
    const noNewScout = getBuildActions(queuedScout).filter(
      (a) => a.type === 'buildShip' && a.designId === SCOUT_DESIGN.id
    );
    expect(noNewScout).toHaveLength(0);

    const colonyShip = makeShip(2, 13, ['ftl_drive', 'colony_base']);
    const troopShip = makeShip(3, 15, ['ftl_drive', 'troop_pod']);
    const onlyCivilians = buildState({
      exploredStarIds: [1],
      shipDesigns: [SCOUT_DESIGN],
      ships: [colonyShip, troopShip],
    });
    const shouldBuild = getBuildActions(onlyCivilians).filter(
      (a) => a.type === 'buildShip' && a.designId === SCOUT_DESIGN.id
    );
    expect(shouldBuild.length).toBeGreaterThan(0);
  });
});

describe('military matching', () => {
  it('targets the strongest visible opponent across player and AIs', () => {
    const state = buildState({
      opponents: {
        '2': { ...PLAYER, id: 2, name: 'Human' },
        '3': { ...PLAYER, id: 3, name: 'AI 3' },
      },
      detectedEnemyShips: [makeEnemyShip(1, 2, 2), makeEnemyShip(2, 3, 2)],
      spottedEnemyShips: [{ id: 3, owner_id: 2 } as never, { id: 4, owner_id: 2 } as never],
    });
    const byOpponent = estimateVisibleOffensiveFleetByOpponent(state);
    expect(byOpponent.get(2)).toBe(2);
    expect(byOpponent.get(3)).toBe(1);
    expect(getStrongestVisibleOpponentOffensivePower(state)).toBe(2);
  });

  it('uses ratio, buffer, and war multiplier for desired warships', () => {
    const state = buildState({
      detectedEnemyShips: [
        makeEnemyShip(1, 2, 2),
        makeEnemyShip(2, 2, 2),
        makeEnemyShip(3, 2, 2),
        makeEnemyShip(4, 2, 2),
      ],
    });
    expect(getDesiredWarshipCount(state, resolveAiConfig())).toBe(6);
    expect(
      getDesiredWarshipCount(state, resolveAiConfig({ military: { militaryRatioToOpponent: 0.5 } }))
    ).toBe(4);
    expect(
      getDesiredWarshipCount(
        { ...state, warState: 'war' },
        resolveAiConfig({ military: { warWarshipMultiplier: 1.5 } })
      )
    ).toBe(9);
  });

  it('counts transit armed ships and all queued weapon designs', () => {
    const transitWarship = makeShip(1, FIGHTER_DESIGN.id, ['ftl_drive', 'weapon_laser'], {
      location_type: 'transit',
    });
    const unarmed = makeShip(2, SCOUT_DESIGN.id, ['ftl_drive']);
    const state = buildState({
      ships: [transitWarship, unarmed],
      shipDesigns: [FIGHTER_DESIGN, FIGHTER_DESIGN_2],
      shipBuildQueues: {
        '1': [queueItem(1, FIGHTER_DESIGN.id), queueItem(2, FIGHTER_DESIGN_2.id)],
      },
    });
    expect(estimateOwnOffensiveFleetPower(state)).toBe(1);
    expect(countQueuedWarships(state)).toBe(2);
  });

  it('excludes static defenses from offensive fleets but keeps them in attack estimates', () => {
    const state = buildState({
      ships: [makeShip(1, FIGHTER_DESIGN.id, ['ftl_drive', 'weapon_laser'])],
      planets: { '1': makePlanet({ owner_id: 1, defense: 3 }) },
      detectedEnemyShips: [makeEnemyShip(2, 2, 2)],
      exploredPlanets: {
        '10': makePlanet({ id: 10, star_id: 2, owner_id: 2, defense: 1 }),
      },
    });
    expect(estimateOwnOffensiveFleetPower(state)).toBe(1);
    expect(estimateOwnMilitaryStrength(state)).toBe(1.5);
    expect(estimateVisibleOffensiveFleetByOpponent(state).get(2)).toBe(1);
    expect(estimateVisibleEnemyMilitaryByOpponent(state).get(2)).toBe(1.5);
    expect(estimateVisibleEnemyMilitary(state)).toBe(1.5);
    expect(getStrongestVisibleOpponentOffensivePower(state)).toBe(1);
  });
});

describe('expansion-to-military build policy', () => {
  it('does not build proactive warships during initial expansion', () => {
    const state = buildState({
      shipDesigns: [FIGHTER_DESIGN],
    });
    const builds = getBuildActions(state).filter(
      (a) => a.type === 'buildShip' && a.designId === FIGHTER_DESIGN.id
    );
    expect(builds).toHaveLength(0);
  });

  it('builds warships after expansion completes without enemy contact and bypasses industry gate', () => {
    const state = withRangeTech(
      buildState({
        planets: { '1': makePlanet({ industry: 30 }) },
        shipDesigns: [FIGHTER_DESIGN],
      })
    );
    const builds = getBuildActions(state).filter(
      (a) => a.type === 'buildShip' && a.designId === FIGHTER_DESIGN.id
    );
    expect(builds.length).toBeGreaterThan(0);
  });

  it('creates the fighter design after expansion completes without enemy contact', () => {
    const state = withRangeTech(
      buildState({
        shipComponents: [FTL_COMPONENT, WEAPON_COMPONENT],
        shipDesigns: [],
      })
    );
    const actions = getCreateDesignActions(state);
    expect(actions.some((a) => a.components.some((c) => c.includes('weapon')))).toBe(true);
  });

  it('bypasses the industry gate on hostile contact and still blocks during initial expansion', () => {
    const blocked = buildState({
      planets: { '1': makePlanet({ industry: 30 }) },
      shipDesigns: [FIGHTER_DESIGN],
    });
    expect(
      getBuildActions(blocked).filter(
        (a) => a.type === 'buildShip' && a.designId === FIGHTER_DESIGN.id
      )
    ).toHaveLength(0);

    const hostile = buildState({
      planets: { '1': makePlanet({ industry: 30 }) },
      detectedEnemyShips: [makeEnemyShip(1, 2, 2)],
      shipDesigns: [FIGHTER_DESIGN],
    });
    expect(
      getBuildActions(hostile).filter(
        (a) => a.type === 'buildShip' && a.designId === FIGHTER_DESIGN.id
      ).length
    ).toBeGreaterThan(0);
  });

  it('builds at least minTroopShips after expansion completes without targets', () => {
    const state = withRangeTech(
      buildState({
        shipDesigns: [TROOP_DESIGN],
        shipComponents: [FTL_COMPONENT],
      })
    );
    const builds = getBuildActions(state).filter(
      (a) => a.type === 'buildShip' && a.designId === TROOP_DESIGN.id
    );
    expect(builds.length).toBeGreaterThanOrEqual(2);
  });

  it('does not duplicate queued troop transports', () => {
    const state = withRangeTech(
      buildState({
        shipDesigns: [TROOP_DESIGN],
        shipComponents: [FTL_COMPONENT],
        shipBuildQueues: { '1': [queueItem(1, TROOP_DESIGN.id)] },
      })
    );
    const builds = getBuildActions(state).filter(
      (a) => a.type === 'buildShip' && a.designId === TROOP_DESIGN.id
    );
    expect(builds).toHaveLength(1);
  });

  it('does not let marginal colonies outrank military production after expansion', () => {
    const state = withRangeTech(
      buildState({
        exploredPlanets: {
          '10': makePlanet({
            id: 10,
            star_id: 1,
            owner_id: null,
            max_pop: 5,
            environment: 'desert',
          }),
        },
        shipDesigns: [COLONY_BASE_DESIGN, FIGHTER_DESIGN],
      })
    );
    const actions = getBuildActions(state);
    expect(actions.some((a) => a.type === 'buildShip' && a.designId === FIGHTER_DESIGN.id)).toBe(
      true
    );
    expect(
      actions.some((a) => a.type === 'buildShip' && a.designId === COLONY_BASE_DESIGN.id)
    ).toBe(false);
  });
});

describe('military sliders', () => {
  it('increases ship allocation and focus after expansion while below target', () => {
    const planet = makePlanet({ industry: 100, population: 5, ecoResources: 20 });
    const expansion = buildState({ turn: 20, planets: { '1': planet } });
    const complete = withRangeTech(buildState({ turn: 20, planets: { '1': planet } }));
    const incompleteSliders = optimizePlanetSliders(planet, PLAYER, expansion);
    const completeSliders = optimizePlanetSliders(planet, PLAYER, complete);

    expect(completeSliders.shipResources).toBeGreaterThan(incompleteSliders.shipResources);
    expect(completeSliders.shipResources).toBeGreaterThanOrEqual(15);
    expect(completeSliders.focus).toBe('shipResources');
  });

  it('keeps minimum research, eco, and military ship allocations', () => {
    const planet = makePlanet({ industry: 20, population: 5 });
    const state = withRangeTech(buildState({ turn: 20, planets: { '1': planet } }));
    const sliders = optimizePlanetSliders(planet, PLAYER, state);
    const sum =
      sliders.shipResources +
      sliders.defenseResources +
      sliders.industryResources +
      sliders.ecoResources +
      sliders.researchResources;
    expect(sliders.shipResources).toBeGreaterThanOrEqual(15);
    expect(sliders.researchResources).toBeGreaterThanOrEqual(20);
    expect(sliders.ecoResources).toBeGreaterThanOrEqual(Math.ceil(planet.stats.clean_eco_cost));
    expect(sum).toBeCloseTo(100, 1);
  });

  it('treats marginal colonies as non-urgent on sliders', () => {
    const planet = makePlanet({ industry: 100, population: 5 });
    const marginal = buildState({
      turn: 20,
      planets: { '1': planet },
      exploredPlanets: {
        '10': makePlanet({ id: 10, star_id: 1, owner_id: null, max_pop: 5, environment: 'desert' }),
      },
    });
    const attractive = buildState({
      turn: 20,
      planets: { '1': planet },
      exploredPlanets: {
        '10': makePlanet({
          id: 10,
          star_id: 1,
          owner_id: null,
          max_pop: 10,
          environment: 'terran',
        }),
      },
    });
    const marginalSliders = optimizePlanetSliders(planet, PLAYER, marginal);
    const attractiveSliders = optimizePlanetSliders(planet, PLAYER, attractive);
    expect(attractiveSliders.shipResources).toBeGreaterThan(marginalSliders.shipResources);
  });
});

describe('post-expansion targeting and search', () => {
  it('sends warships toward spotted enemy ships', () => {
    const state = buildState({
      exploredStarIds: [1, 2],
      ships: [makeShip(1, FIGHTER_DESIGN.id, ['ftl_drive', 'weapon_laser'])],
      spottedEnemyShips: [
        {
          id: 9,
          owner_id: 2,
          name: 'Spotted',
          location_type: 'star',
          location_id: 2,
          star_id: 2,
          transit_dest_x: null,
          transit_dest_y: null,
          transit_progress: 0,
          design_name: 'Fighter',
          hull_size: 'small',
        },
      ],
    });
    const move = getMovementActions(state).find((a) => a.type === 'moveShip' && a.shipId === 1);
    expect(move).toBeDefined();
    if (move && move.type === 'moveShip') expect(move.destStarId).toBe(2);
  });

  it('sends surplus warships to search unexplored reachable stars when no target is known', () => {
    const state = withRangeTech(
      buildState({
        exploredStarIds: [1],
        shipDesigns: [FIGHTER_DESIGN],
        shipComponents: [],
        ships: [makeShip(1, FIGHTER_DESIGN.id, ['ftl_drive', 'weapon_laser'])],
      })
    );
    expect(isInitialExpansionComplete(state)).toBe(true);
    const move = getMovementActions(state).find((a) => a.type === 'moveShip' && a.shipId === 1);
    expect(move).toBeDefined();
    if (move && move.type === 'moveShip') expect(move.destStarId).toBe(2);
  });

  it('never lets warships enter scout movement', () => {
    const state = buildState({
      exploredStarIds: [1],
      shipDesigns: [FIGHTER_DESIGN],
      ships: [makeShip(1, FIGHTER_DESIGN.id, ['ftl_drive', 'weapon_laser'])],
    });
    const move = getMovementActions(state).find((a) => a.type === 'moveShip' && a.shipId === 1);
    expect(move).toBeUndefined();
  });

  it('orders troop destinations by invasion score adjusted by distance', () => {
    const nearLow = makePlanet({
      id: 10,
      star_id: 2,
      owner_id: 2,
      max_pop: 1,
      population: 0,
      defense: 0,
      environment: 'terran',
    });
    const farHigh = makePlanet({
      id: 11,
      star_id: 3,
      owner_id: 2,
      max_pop: 10,
      population: 5,
      defense: 0,
      environment: 'terran',
    });
    const state = withRangeTech(
      buildState({
        player: { ...PLAYER, max_ship_range: 1 },
        stars: [makeStar(1, 0), makeStar(2, 0.05), makeStar(3, 0.2)],
        exploredStarIds: [1, 2, 3],
        exploredPlanets: { '10': nearLow, '11': farHigh },
        shipDesigns: [TROOP_DESIGN],
        ships: [makeShip(1, TROOP_DESIGN.id, ['ftl_drive', 'troop_pod'], { troops: 1 })],
      })
    );
    const move = getMovementActions(state).find((a) => a.type === 'moveShip' && a.shipId === 1);
    expect(move).toBeDefined();
    if (move && move.type === 'moveShip') expect(move.destStarId).toBe(3);
  });

  it('respects maxInvasionTargets and skips treaty-locked opponents', () => {
    const nearLow = makePlanet({
      id: 10,
      star_id: 2,
      owner_id: 2,
      max_pop: 5,
      population: 2,
      defense: 0,
    });
    const farHigh = makePlanet({
      id: 11,
      star_id: 3,
      owner_id: 2,
      max_pop: 10,
      population: 5,
      defense: 0,
    });
    const state = withRangeTech(
      buildState({
        player: { ...PLAYER, max_ship_range: 1 },
        stars: [makeStar(1, 0), makeStar(2, 0.05), makeStar(3, 0.2)],
        exploredStarIds: [1, 2, 3],
        exploredPlanets: { '10': nearLow, '11': farHigh },
        shipDesigns: [TROOP_DESIGN],
        ships: [
          makeShip(1, TROOP_DESIGN.id, ['ftl_drive', 'troop_pod'], { troops: 1 }),
          makeShip(2, TROOP_DESIGN.id, ['ftl_drive', 'troop_pod'], { troops: 1 }),
        ],
      })
    );
    const config = resolveAiConfig({ military: { maxInvasionTargets: 1 } });
    const moves = getMovementActions(state, config).filter((a) => a.type === 'moveShip');
    expect(moves).toHaveLength(1);

    const locked = buildState({
      exploredStarIds: [1, 2],
      stars: [makeStar(1, 0), makeStar(2, 0.1)],
      ships: [makeShip(1, FIGHTER_DESIGN.id, ['ftl_drive', 'weapon_laser'])],
      spottedEnemyShips: [
        {
          id: 9,
          owner_id: 2,
          name: 'Spotted',
          location_type: 'star',
          location_id: 2,
          star_id: 2,
          transit_dest_x: null,
          transit_dest_y: null,
          transit_progress: 0,
          design_name: 'Fighter',
          hull_size: 'small',
        },
      ],
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'alliance', treatyLocked: true }],
    });
    expect(getMovementActions(locked).some((a) => a.type === 'moveShip' && a.shipId === 1)).toBe(
      false
    );
  });
});

describe('proactive war gating', () => {
  it('does not declare war or break treaties during initial expansion from a weaker known opponent alone', () => {
    const state = buildState({
      ships: [makeShip(1, FIGHTER_DESIGN.id, ['ftl_drive', 'weapon_laser'])],
      exploredPlanets: {
        '10': makePlanet({ id: 10, star_id: 2, owner_id: 2, defense: 0 }),
      },
      diplomaticStates: [{ opponentId: 2, standing: 50, treaty: 'non_aggression' }],
    });
    expect(getOffensiveOpponentIds(state).size).toBe(0);
    expect(getTreatyBreakTargets(state)).toEqual([]);
    expect(getOffensiveWarDeclarationActions(state)).toEqual([]);
  });
});

describe('expanded military build allocation', () => {
  it('keeps pre-military expansion attractive-only under hostile contact', () => {
    const marginalPlanets = Object.fromEntries(
      [
        [10, 'desert', 5],
        [11, 'desert', 5],
        [12, 'arid', 6],
      ].map(([id, environment, max_pop]) => [
        String(id),
        makePlanet({
          id: id as number,
          star_id: 2,
          owner_id: null,
          environment: environment as string,
          max_pop: max_pop as number,
        }),
      ])
    );
    const state = buildState({
      shipDesigns: [COLONY_SHIP_DESIGN, FIGHTER_DESIGN, TROOP_DESIGN],
      shipComponents: [
        FTL_COMPONENT,
        WEAPON_COMPONENT,
        {
          id: 3,
          name: 'colony_base',
          slot_cost: 4,
          production_cost: 150,
          min_hull_size: 'small',
          effects: { colonize: true, pop: 0.1 },
          tech_name: null,
        },
      ],
      exploredStarIds: [1, 2],
      exploredPlanets: {
        ...marginalPlanets,
        '20': makePlanet({
          id: 20,
          star_id: 2,
          owner_id: null,
          environment: 'terran',
          max_pop: 10,
        }),
      },
      detectedEnemyShips: [makeEnemyShip(2, 2, 1, true)],
    });
    expect(isInitialExpansionComplete(state)).toBe(false);
    expect(hasHostileContact(state)).toBe(true);
    const config = {
      ...DEFAULT_AI_CONFIG,
      military: { ...DEFAULT_AI_CONFIG.military, maxQueueItems: 5 },
    };
    const actions = getBuildActions(state, config);
    expect(actions.some((a) => a.type === 'buildShip' && a.designId === FIGHTER_DESIGN.id)).toBe(
      true
    );
  });

  it('reserves queue slots for minimum troop transports alongside warships', () => {
    const state = withRangeTech(
      buildState({
        shipDesigns: [FIGHTER_DESIGN, TROOP_DESIGN],
        shipComponents: [FTL_COMPONENT, WEAPON_COMPONENT],
      })
    );
    const actions = getBuildActions(state);
    expect(actions.some((a) => a.type === 'buildShip' && a.designId === FIGHTER_DESIGN.id)).toBe(
      true
    );
    expect(
      actions.filter((a) => a.type === 'buildShip' && a.designId === TROOP_DESIGN.id).length
    ).toBeGreaterThanOrEqual(2);
  });
});

describe('best weapon ship design', () => {
  const COMPONENTS = [
    FTL_COMPONENT,
    {
      id: 2,
      name: 'weapon_laser',
      slot_cost: 2,
      production_cost: 40,
      min_hull_size: null,
      effects: { attack: 2 },
      tech_name: null,
    },
    {
      id: 3,
      name: 'weapon_missile',
      slot_cost: 2,
      production_cost: 55,
      min_hull_size: null,
      effects: { attack: 4 },
      tech_name: 'Missile Systems',
    },
    {
      id: 4,
      name: 'weapon_plasma',
      slot_cost: 2,
      production_cost: 70,
      min_hull_size: 'medium',
      effects: { attack: 8 },
      tech_name: 'Plasma Weapons',
    },
    {
      id: 5,
      name: 'weapon_antimatter',
      slot_cost: 2,
      production_cost: 145,
      min_hull_size: 'large',
      effects: { attack: 20 },
      tech_name: 'Antimatter Weapons',
    },
  ] as unknown as AiGameState['shipComponents'];
  const WEAPON_HULLS = [
    { id: 21, name: 'small', slots: 4, base_cost: 100, base_hp: 20 },
    { id: 22, name: 'medium', slots: 8, base_cost: 200, base_hp: 40 },
    { id: 23, name: 'large', slots: 16, base_cost: 400, base_hp: 80 },
  ] as unknown as AiGameState['hullSizes'];

  it('uses laser when no better weapon is researched', () => {
    const state = withRangeTech(
      buildState({
        shipDesigns: [],
        shipComponents: COMPONENTS,
        hullSizes: WEAPON_HULLS,
        research: { ...buildState().research, researchedTechNames: [] },
      })
    );
    const warship = getCreateDesignActions(state).find((a) =>
      a.components.some((c) => c.includes('weapon'))
    );
    expect(warship?.components.filter((c) => c !== 'ftl_drive')).toEqual(['weapon_laser']);
  });

  it('uses the best researched weapon and ignores locked weapons', () => {
    const state = withRangeTech(
      buildState({
        shipDesigns: [],
        shipComponents: COMPONENTS,
        hullSizes: WEAPON_HULLS,
        research: { ...buildState().research, researchedTechNames: ['Missile Systems'] },
      })
    );
    const warship = getCreateDesignActions(state).find((a) =>
      a.components.some((c) => c.includes('weapon'))
    );
    expect(warship?.components).toContain('weapon_missile');
    expect(warship?.components).not.toContain('weapon_laser');
    expect(warship?.components).not.toContain('weapon_plasma');
  });

  it('picks a hull that satisfies the best weapon minimum hull size', () => {
    const state = withRangeTech(
      buildState({
        shipDesigns: [],
        shipComponents: COMPONENTS,
        hullSizes: WEAPON_HULLS,
        research: {
          ...buildState().research,
          researchedTechNames: ['Missile Systems', 'Plasma Weapons'],
        },
      })
    );
    const warship = getCreateDesignActions(state).find((a) =>
      a.components.some((c) => c.includes('weapon'))
    );
    expect(warship?.hullSize).toBe('medium');
    expect(warship?.components.every((c) => c === 'ftl_drive' || c === 'weapon_plasma')).toBe(true);
    expect(warship?.components.filter((c) => c === 'weapon_plasma').length).toBeGreaterThan(1);

    const large = withRangeTech(
      buildState({
        shipDesigns: [],
        shipComponents: COMPONENTS,
        hullSizes: WEAPON_HULLS,
        research: {
          ...buildState().research,
          researchedTechNames: ['Missile Systems', 'Plasma Weapons', 'Antimatter Weapons'],
        },
      })
    );
    const largeWarship = getCreateDesignActions(large).find((a) =>
      a.components.some((c) => c.includes('weapon'))
    );
    expect(largeWarship?.hullSize).toBe('large');
    expect(largeWarship?.components).toContain('weapon_antimatter');
  });

  it('creates a new design when the owned warship has a weaker weapon', () => {
    const state = withRangeTech(
      buildState({
        shipDesigns: [FIGHTER_DESIGN],
        shipComponents: COMPONENTS,
        hullSizes: WEAPON_HULLS,
        research: { ...buildState().research, researchedTechNames: ['Missile Systems'] },
        galaxyShipDesignNames: ['AI Fighter'],
      })
    );
    const warships = getCreateDesignActions(state).filter((a) =>
      a.components.some((c) => c.includes('weapon'))
    );
    expect(warships).toHaveLength(1);
    expect(warships[0].components).toContain('weapon_missile');
    expect(warships[0].name).toBe('AI Fighter 2');
  });

  it('does not create another design when an owned warship already uses the best weapon', () => {
    const missileDesign = {
      id: 12,
      name: 'AI Fighter 2',
      hull_size: 'small',
      components: ['ftl_drive', 'weapon_missile'],
      owner_id: 1,
    };
    const state = withRangeTech(
      buildState({
        shipDesigns: [FIGHTER_DESIGN, missileDesign],
        shipComponents: COMPONENTS,
        hullSizes: WEAPON_HULLS,
        research: { ...buildState().research, researchedTechNames: ['Missile Systems'] },
      })
    );
    const warships = getCreateDesignActions(state).filter((a) =>
      a.components.some((c) => c.includes('weapon'))
    );
    expect(warships).toHaveLength(0);
  });

  it('generates design names unique across the galaxy and reuses suffixed own designs', () => {
    const state = buildState({
      shipDesigns: [{ ...SCOUT_DESIGN, name: 'AI Scout 2' }],
      shipComponents: COMPONENTS,
      hullSizes: WEAPON_HULLS,
      galaxyShipDesignNames: ['AI Scout', 'AI Scout 2', 'AI Scout 3', 'AI Transport'],
    });
    const actions = getCreateDesignActions(state);
    const scout = actions.find(
      (a) => a.components.includes('ftl_drive') && a.components.length === 1
    );
    const transport = actions.find(
      (a) => a.components.includes('colony_pod') && a.components.includes('ftl_drive')
    );
    expect(scout).toBeUndefined();
    expect(transport?.name).toBe('AI Transport 2');
  });

  it('builds the strongest weapon design and defers obsolete upgrades', () => {
    const missileDesign = {
      id: 12,
      name: 'AI Fighter 2',
      hull_size: 'small',
      components: ['ftl_drive', 'weapon_missile'],
      owner_id: 1,
    };
    const state = withRangeTech(
      buildState({
        planets: { '1': makePlanet({ industry: 30 }) },
        shipDesigns: [FIGHTER_DESIGN, missileDesign],
        shipComponents: COMPONENTS,
        hullSizes: WEAPON_HULLS,
        research: { ...buildState().research, researchedTechNames: ['Missile Systems'] },
      })
    );
    const builds = getBuildActions(state).filter((a) => a.type === 'buildShip');
    expect(builds.length).toBeGreaterThan(0);
    expect(builds.every((a) => a.designId === missileDesign.id)).toBe(true);

    const upgradePending = withRangeTech(
      buildState({
        planets: { '1': makePlanet({ industry: 30 }) },
        shipDesigns: [FIGHTER_DESIGN],
        shipComponents: COMPONENTS,
        hullSizes: WEAPON_HULLS,
        research: { ...buildState().research, researchedTechNames: ['Missile Systems'] },
      })
    );
    const pendingBuilds = getBuildActions(upgradePending).filter((a) => a.type === 'buildShip');
    expect(pendingBuilds.filter((a) => a.designId === FIGHTER_DESIGN.id)).toHaveLength(0);
  });
});
