import { describe, expect, it } from 'vitest';
import type { AiGameState, SetResearchAction } from '../types.js';
import { getResearchActions } from '../researchStrategy.js';
import type { PlanetWithStats, Player, Tech } from '@mooo/shared';

const playerWith = (overrides: Partial<Player> = {}): Player =>
  ({
    id: 1,
    max_ship_range: 0.1,
    diplomacy_enabled: 0,
    governors_enabled: 0,
    ...overrides,
  }) as Player;

const planet = (overrides: Partial<PlanetWithStats> = {}): PlanetWithStats =>
  ({
    id: 1,
    star_id: 1,
    owner_id: 1,
    max_pop: 9.6,
    environment: 'terran',
    special: 'none',
    ...overrides,
  }) as PlanetWithStats;

function makeTech(category: Tech['category'], level = 1): Tech {
  return {
    id: level,
    name: `${category}_${level}`,
    description: '',
    category,
    level,
    cost: 30,
    operation: 'set',
    target_table: 'players',
    target_column: '',
    target_value: '',
    effect: '',
  };
}

function buildState(overrides: Partial<AiGameState> = {}): AiGameState {
  const categories = [
    'industry',
    'research',
    'defense',
    'planetology',
    'propulsion',
    'sociology',
  ] as const;
  const categoryTechs = Object.fromEntries(
    categories.map((cat) => [cat, [{ level: 1, cost: 30, techs: [makeTech(cat)] }]])
  ) as AiGameState['research']['categoryTechs'];
  const zero = Object.fromEntries(
    categories.map((cat) => [cat, 0])
  ) as AiGameState['research']['progress'];
  const levels = Object.fromEntries(
    categories.map((cat) => [cat, cat === 'sociology' ? 0 : 1])
  ) as AiGameState['research']['currentLevels'];

  return {
    turn: 10,
    player: playerWith(),
    opponents: { '2': playerWith({ id: 2 }) },
    stars: [
      {
        id: 1,
        type: 'yellow',
        name: 'Sol',
        x: 0.1,
        y: 0.1,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
      {
        id: 2,
        type: 'yellow',
        name: 'Alpha',
        x: 0.9,
        y: 0.9,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ],
    planets: { '1': planet({ id: 1, owner_id: 1, star_id: 1 }) },
    exploredPlanets: {},
    exploredStarIds: [1],
    ships: [],
    detectedEnemyShips: [],
    spottedEnemyShips: [],
    research: {
      points: 0,
      researchPerTurn: 20,
      allocation: {
        industry: 20,
        research: 20,
        defense: 20,
        planetology: 20,
        propulsion: 20,
        sociology: 0,
        focus: 'industry',
        lockedCategories: '',
      },
      progress: zero,
      currentLevels: levels,
      maxLevels: zero,
      researchedTechIds: [],
      researchedTechNames: [],
      visibleTechs: [],
      categoryTechs,
      completedTechs: [],
    },
    shipDesigns: [],
    shipBuildQueues: {},
    hullSizes: [],
    shipComponents: [],
    planetSpecials: [],
    starTypes: [],
    warState: 'peace',
    battleResults: [],
    lastTurnPlanetsLost: 0,
    diplomaticStates: [],
    ...overrides,
  };
}

function allocationAction(actions: ReturnType<typeof getResearchActions>): SetResearchAction {
  return actions.find(
    (a): a is SetResearchAction => a.type === 'setResearch' && a.techId === null
  )!;
}

function categoryActions(actions: ReturnType<typeof getResearchActions>): SetResearchAction[] {
  return actions.filter(
    (a): a is SetResearchAction => a.type === 'setResearch' && a.category !== undefined
  );
}

describe('first-contact Sociology research', () => {
  it('does not research Sociology before encountering another player', () => {
    const actions = getResearchActions(buildState());
    const allocation = allocationAction(actions);

    expect(allocation.allocation?.sociology).toBe(0);
    expect(categoryActions(actions).some((a) => a.category === 'sociology')).toBe(false);
  });

  it('rushes Sociology level 1 after a diplomatic contact', () => {
    const state = buildState({ diplomaticStates: [{ opponentId: 2, standing: 0 }] });
    const actions = getResearchActions(state);
    const allocation = allocationAction(actions);

    expect(allocation.allocation?.sociology).toBe(100);
    for (const cat of ['industry', 'research', 'defense', 'planetology', 'propulsion']) {
      expect(allocation.allocation?.[cat]).toBe(0);
    }
    expect(categoryActions(actions)).toContainEqual({
      type: 'setResearch',
      category: 'sociology',
      techId: 1,
    });
  });

  it('triggers on an explored enemy planet', () => {
    const state = buildState({
      exploredPlanets: { '2': planet({ id: 2, owner_id: 2, star_id: 2 }) },
      exploredStarIds: [1, 2],
    });
    const actions = getResearchActions(state);

    expect(allocationAction(actions).allocation?.sociology).toBe(100);
    expect(categoryActions(actions).some((a) => a.category === 'sociology')).toBe(true);
  });

  it('triggers on a detected enemy ship', () => {
    const state = buildState({
      detectedEnemyShips: [{ owner_id: 2 } as never],
    });
    const actions = getResearchActions(state);

    expect(allocationAction(actions).allocation?.sociology).toBe(100);
    expect(categoryActions(actions).some((a) => a.category === 'sociology')).toBe(true);
  });

  it('does not duplicate selection when level 1 is already the current target', () => {
    const base = buildState({ diplomaticStates: [{ opponentId: 2, standing: 0 }] });
    const state = {
      ...base,
      research: {
        ...base.research,
        currentLevels: { ...base.research.currentLevels, sociology: 1 },
      },
    };
    const actions = getResearchActions(state);

    expect(allocationAction(actions).allocation?.sociology).toBe(100);
    expect(categoryActions(actions).filter((a) => a.category === 'sociology')).toHaveLength(0);
  });

  it('returns to normal research once Diplomacy is unlocked', () => {
    const state = buildState({
      player: playerWith({ diplomacy_enabled: 1 }),
      diplomaticStates: [{ opponentId: 2, standing: 0 }],
    });
    const actions = getResearchActions(state);
    const allocation = allocationAction(actions);

    expect(allocation.allocation?.sociology).toBeGreaterThan(0);
    expect(allocation.allocation?.sociology).toBeLessThan(100);
  });
});
