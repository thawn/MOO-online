/**
 * Regression tests for gameStore derived stores after end-turn update.
 *
 * The bug: after endTurn() called set(newData) on the store, the derived stores
 * (ownedPlanets, exploredPlanets) correctly updated, but the selectedPlanet
 * variable in App.svelte was never refreshed from them.
 *
 * These tests verify that the store-side of the fix is correct: derived stores
 * emit fresh planet data when the underlying gameStore is updated via endTurn().
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { get } from 'svelte/store';

// ── Mock setup ────────────────────────────────────────────────────────────────

// Mock localStorage before importing the store (it reads at module init)
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      store = {};
    },
  };
})();
vi.stubGlobal('localStorage', localStorageMock);

// Mock the API client so we can control what endTurn/load return
vi.mock('../../api/client.js', () => ({
  api: {
    getPlayerGameData: vi.fn(),
    newGalaxy: vi.fn(),
    storeUserInput: vi.fn(),
    nextTurn: vi.fn(),
    resolveTreatyOffer: vi.fn(),
  },
}));

import {
  gameStore,
  ownedPlanets,
  exploredPlanets,
  getPendingInput,
  pendingPlanetUpdates,
  queuePlanetUpdate,
  queueStarUpdate,
  queueShipUpdate,
  selectPlanet,
  getSelectedPlanetForStar,
  researchState,
  pendingTreatyOffers,
} from '../gameStore.js';
import { api } from '../../api/client.js';
import type { GameStateResponse, PlanetWithStats } from '@mooo/shared';

// ── Fixtures ──────────────────────────────────────────────────────────────────

const STATS = {
  useable_industry: 50,
  max_industry: 100,
  current_gdp: 500,
  clean_eco_cost: 10,
  bonus: { gdp: 0, industry: 0, research: 0, pop_growth: 0 },
};

function makePlanet(
  id: number,
  population: number,
  extra: Partial<PlanetWithStats> = {}
): PlanetWithStats {
  return {
    id,
    star_id: 1,
    name: `Planet ${id}`,
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 9.6,
    owner_id: 1,
    industry: 50,
    population,
    defense: 0,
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
    stats: STATS,
    ...extra,
  };
}

const BASE_PLAYER = {
  id: 1,
  name: 'P1',
  color: '#fff',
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
  can_redirect_ships: 0,
  detection_range: 3,
  empire_focus: 'balanced',
  ftl_speed: 0.01,
  ship_detection_range: 2,
  max_ship_range: 0.1,
  colonizable_env: ['desert', 'terran', 'gaia'],
  colony_multiplier: 100,
  terraform_level: 0,
  research_points: 0,
  turn: 0,
};

function makeGameState(
  ownedMap: Record<string, PlanetWithStats>,
  exploredMap: Record<string, PlanetWithStats> = {}
): GameStateResponse {
  return {
    message: 'ok',
    gameId: 100,
    stars: [],
    planets: { owned: ownedMap, explored: exploredMap },
    players: { player: { '1': BASE_PLAYER }, opponents: {} },
    ships: { own: [], detected: [], spotted: [] },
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
      categoryTechs: { industry: [], research: [], defense: [], planetology: [], propulsion: [] },
      completedTechs: [],
    },
    config: {
      species: ['Human'],
      speciesFtlSpeeds: {},
      planetSpecials: [],
      starTypes: [],
      shipDesigns: [],
      shipBuildQueues: {},
      hullSizes: [],
      shipComponents: [],
      allShipComponents: [],
      planetEnvironments: [],
      planetSizes: [],
      techBonuses: {},
      fleets: [],
      galaxyScale: 100,
    },
    turn: 0,
    battles: [],
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('ownedPlanets derived store', () => {
  it('is empty when gameStore has not been loaded', () => {
    expect(get(ownedPlanets)).toEqual([]);
  });

  it('reflects game state after load()', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(
      makeGameState({ '1': makePlanet(1, 5) })
    );
    await gameStore.load(1);
    expect(get(ownedPlanets)).toHaveLength(1);
    expect(get(ownedPlanets)[0].population).toBe(5);
  });

  it('updates with fresh planet data after endTurn() (regression)', async () => {
    // Load initial state
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(
      makeGameState({ '1': makePlanet(1, 5, { industryResources: 80, ecoResources: 20 }) })
    );
    await gameStore.load(1);
    expect(get(ownedPlanets)[0].population).toBe(5);

    // End turn: server returns updated population and slider values
    vi.mocked(api.nextTurn).mockResolvedValueOnce(
      makeGameState({ '1': makePlanet(1, 6, { industryResources: 60, ecoResources: 40 }) })
    );
    await gameStore.endTurn(1);

    const planets = get(ownedPlanets);
    expect(planets).toHaveLength(1);
    expect(planets[0].population).toBe(6);
    expect(planets[0].industryResources).toBe(60);
    expect(planets[0].ecoResources).toBe(40);
  });

  it('reflects updates to multiple owned planets after endTurn()', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(
      makeGameState({ '1': makePlanet(1, 5), '2': makePlanet(2, 3) })
    );
    await gameStore.load(1);
    expect(get(ownedPlanets)).toHaveLength(2);

    vi.mocked(api.nextTurn).mockResolvedValueOnce(
      makeGameState({ '1': makePlanet(1, 6), '2': makePlanet(2, 4) })
    );
    await gameStore.endTurn(1);

    const planets = get(ownedPlanets);
    expect(planets.find((p) => p.id === 1)!.population).toBe(6);
    expect(planets.find((p) => p.id === 2)!.population).toBe(4);
  });
});

describe('exploredPlanets derived store', () => {
  it('updates explored planet pollution after endTurn()', async () => {
    const explored = makePlanet(10, 0, { owner_id: null });

    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(
      makeGameState({}, { '10': { ...explored, pollution: 0 } })
    );
    await gameStore.load(1);
    expect(get(exploredPlanets)[0].pollution).toBe(0);

    vi.mocked(api.nextTurn).mockResolvedValueOnce(
      makeGameState({}, { '10': { ...explored, pollution: 5 } })
    );
    await gameStore.endTurn(1);
    expect(get(exploredPlanets)[0].pollution).toBe(5);
  });
});

describe('pending ship input normalization', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('preserves boolean ship updates from localStorage when ending turn', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValue(makeGameState({}));
    await gameStore.load(1);
    localStorage.setItem(
      'mooo_pending_input',
      JSON.stringify({
        ships: { '42': { is_retreating: true } },
      })
    );
    vi.mocked(api.nextTurn).mockResolvedValueOnce(makeGameState({}));

    await gameStore.endTurn(1);

    expect(api.storeUserInput).toHaveBeenCalledWith({
      currentPlayer: 1,
      ships: { '42': { is_retreating: true } },
    });
    vi.mocked(api.getPlayerGameData).mockReset();
  });
});

describe('pending input game identity', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  async function load(gameId: number, turn = 0, playerId = 1) {
    const state = { ...makeGameState({}), gameId, turn };
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(state);
    await gameStore.load(playerId);
  }

  it('retains queued orders when reloading the same game, player and turn', async () => {
    await load(100);
    queuePlanetUpdate(97, 'name', 'Home');
    await load(100);
    expect(getPendingInput().planets?.['97']?.name).toBe('Home');
    expect(get(pendingPlanetUpdates)['97']?.name).toBe('Home');
  });

  it.each([
    ['game', 101, 0, 1],
    ['turn', 100, 1, 1],
    ['player', 100, 0, 2],
  ])('discards queued orders when the %s changes', async (_, gameId, turn, playerId) => {
    await load(100);
    queuePlanetUpdate(97, 'name', 'Home');
    await load(gameId, turn, playerId);
    expect(getPendingInput()).toEqual({});
    expect(get(pendingPlanetUpdates)).toEqual({});
  });

  it('discards legacy orders with no identity on first load', async () => {
    localStorage.setItem(
      'mooo_pending_input',
      JSON.stringify({ planets: { '97': { name: 'Old' } } })
    );
    await load(100);
    expect(getPendingInput()).toEqual({});
  });

  it('does not submit orders if another device replaced the game', async () => {
    await load(100);
    queuePlanetUpdate(97, 'name', 'Home');
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce({ ...makeGameState({}), gameId: 101 });
    vi.mocked(api.nextTurn).mockResolvedValueOnce({ ...makeGameState({}), gameId: 101, turn: 1 });
    await gameStore.endTurn(1);
    expect(api.storeUserInput).not.toHaveBeenCalled();
    expect(getPendingInput()).toEqual({});
  });

  it('associates edits from an older tab with that tab’s game', async () => {
    await load(100);
    localStorage.setItem(
      'mooo_pending_input_context',
      JSON.stringify({ gameId: 101, playerId: 1, turn: 0 })
    );
    queuePlanetUpdate(97, 'name', 'Old game');
    await load(101);
    expect(getPendingInput()).toEqual({});
  });

  it('still loads the game when localStorage is unavailable', async () => {
    const getItem = vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    try {
      await expect(load(100)).resolves.toBeUndefined();
    } finally {
      getItem.mockRestore();
    }
  });

  it('does not submit orders if their context cannot be cleared', async () => {
    await load(100);
    queuePlanetUpdate(97, 'name', 'Home');
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce({ ...makeGameState({}), gameId: 101 });
    const removeItem = vi.spyOn(localStorage, 'removeItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    try {
      await expect(gameStore.endTurn(1)).rejects.toThrow('Unable to verify pending input context');
      expect(api.storeUserInput).not.toHaveBeenCalled();
      expect(api.nextTurn).not.toHaveBeenCalled();
    } finally {
      removeItem.mockRestore();
    }
  });
});

describe('getPendingInput', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns planet slider values from localStorage', () => {
    localStorage.setItem(
      'mooo_pending_input',
      JSON.stringify({
        planets: {
          '1': {
            shipResources: 50,
            defenseResources: 20,
            industryResources: 10,
            ecoResources: 10,
            researchResources: 10,
            focus: 'shipResources',
          },
        },
      })
    );

    const pending = getPendingInput();
    expect(pending.planets).toBeDefined();
    expect(pending.planets?.['1']).toEqual({
      shipResources: 50,
      defenseResources: 20,
      industryResources: 10,
      ecoResources: 10,
      researchResources: 10,
      focus: 'shipResources',
    });
  });

  it('returns multiple planet updates from localStorage', () => {
    localStorage.setItem(
      'mooo_pending_input',
      JSON.stringify({
        planets: {
          '1': { shipResources: 50, focus: 'shipResources' },
          '2': { industryResources: 80, focus: 'industryResources' },
        },
      })
    );

    const pending = getPendingInput();
    expect(pending.planets?.['1']).toEqual({ shipResources: 50, focus: 'shipResources' });
    expect(pending.planets?.['2']).toEqual({ industryResources: 80, focus: 'industryResources' });
  });

  it('returns empty object when localStorage is empty', () => {
    expect(getPendingInput()).toEqual({});
  });
});

describe('queuePlanetUpdate', () => {
  beforeEach(() => {
    localStorage.removeItem('mooo_pending_input');
  });

  it('stores a planet update in localStorage', () => {
    queuePlanetUpdate(1, 'name', 'New Planet');
    const raw = JSON.parse(localStorage.getItem('mooo_pending_input')!);
    expect(raw.planets['1'].name).toBe('New Planet');
  });

  it('accumulates multiple updates for same planet', () => {
    queuePlanetUpdate(1, 'name', 'New Planet');
    queuePlanetUpdate(1, 'focus', 'shipResources');
    const raw = JSON.parse(localStorage.getItem('mooo_pending_input')!);
    expect(raw.planets['1'].name).toBe('New Planet');
    expect(raw.planets['1'].focus).toBe('shipResources');
  });
});

describe('queueStarUpdate', () => {
  beforeEach(() => {
    localStorage.removeItem('mooo_pending_input');
  });

  it('stores a star update in localStorage', () => {
    queueStarUpdate(1, 'name', 'New Star');
    const raw = JSON.parse(localStorage.getItem('mooo_pending_input')!);
    expect(raw.stars['1'].name).toBe('New Star');
  });
});

describe('queueShipUpdate', () => {
  beforeEach(() => {
    localStorage.removeItem('mooo_pending_input');
  });

  it('stores a ship name update', () => {
    queueShipUpdate(1, 'name', 'My Ship');
    const raw = JSON.parse(localStorage.getItem('mooo_pending_input')!);
    expect(raw.ships['1'].name).toBe('My Ship');
  });

  it('stores a ship boolean update', () => {
    queueShipUpdate(1, 'is_retreating', true);
    const raw = JSON.parse(localStorage.getItem('mooo_pending_input')!);
    expect(raw.ships['1'].is_retreating).toBe(true);
  });
});

describe('selectPlanet', () => {
  beforeEach(() => {
    localStorage.removeItem('mooo_selected_planets');
  });

  it('stores selected planet in localStorage', () => {
    selectPlanet(1, 5);
    const raw = JSON.parse(localStorage.getItem('mooo_selected_planets')!);
    expect(raw[1]).toBe(5);
  });

  it('overwrites previous selection for same star', () => {
    selectPlanet(1, 5);
    selectPlanet(1, 7);
    const raw = JSON.parse(localStorage.getItem('mooo_selected_planets')!);
    expect(raw[1]).toBe(7);
  });

  it('keeps different stars separate', () => {
    selectPlanet(1, 5);
    selectPlanet(2, 10);
    const raw = JSON.parse(localStorage.getItem('mooo_selected_planets')!);
    expect(raw[1]).toBe(5);
    expect(raw[2]).toBe(10);
  });
});

describe('getSelectedPlanetForStar', () => {
  beforeEach(() => {
    localStorage.removeItem('mooo_selected_planets');
  });

  it('returns null when nothing stored', () => {
    expect(getSelectedPlanetForStar(1)).toBeNull();
  });

  it('returns stored planet id', () => {
    selectPlanet(1, 5);
    expect(getSelectedPlanetForStar(1)).toBe(5);
  });

  it('returns null for different star', () => {
    selectPlanet(1, 5);
    expect(getSelectedPlanetForStar(2)).toBeNull();
  });
});

describe('battle read state preservation', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    api.getPlayerGameData.mockResolvedValueOnce(makeGameState({}));
    await gameStore.load(1);
  });

  function makeBattle(dbRowId: number, starName = 'Alpha') {
    return {
      dbRowId,
      star_id: 1,
      starName,
      attackerOwnerId: 1,
      defenderOwnerId: 2,
      rounds: [],
      attackerSurvivors: [],
      defenderSurvivors: [],
      attackerRetreated: false,
      defenderRetreated: false,
      winnerOwnerId: 1,
      interceptingPlayerId: null,
      isClearAttack: false,
    };
  }

  function makeState(
    battles: typeof makeBattle extends (...args: never[]) => infer R
      ? (R & { read?: boolean })[]
      : never
  ) {
    const base = makeGameState({});
    return { ...base, battles: battles as any };
  }

  it('preserves read state on existing battles after load()', async () => {
    // Load initial state with battles
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(
      makeState([makeBattle(1), makeBattle(2)])
    );
    await gameStore.load(1);
    expect(get(gameStore)?.battles).toHaveLength(2);

    // Mark battle 1 as read
    gameStore.markBattleRead(1);
    const before = get(gameStore)?.battles;
    expect(before?.[0].read).toBe(true);
    expect(before?.[1].read).toBe(false);

    // Reload — should preserve read state
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(
      makeState([makeBattle(1), makeBattle(2)])
    );
    await gameStore.load(1);

    const after = get(gameStore)?.battles;
    expect(after?.[0].read).toBe(true);
    expect(after?.[1].read).toBe(false);
  });

  it('drops read state for battles removed from DB after load()', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(
      makeState([makeBattle(1), makeBattle(2)])
    );
    await gameStore.load(1);

    gameStore.markBattleRead(1);
    gameStore.markBattleRead(2);

    // Reload — battle 2 removed (cleared by user)
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(makeState([makeBattle(1)]));
    await gameStore.load(1);

    const after = get(gameStore)?.battles;
    expect(after).toHaveLength(1);
    expect(after?.[0].dbRowId).toBe(1);
    expect(after?.[0].read).toBe(true);
  });

  it('new battles from endTurn are unread (server deletes all old battles)', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(makeState([makeBattle(1)]));
    await gameStore.load(1);

    gameStore.markBattleRead(1);

    // endTurn — battle 1 is gone (server clears all), battle 3 is new
    vi.mocked(api.nextTurn).mockResolvedValueOnce(makeState([makeBattle(3, 'Beta')]));
    await gameStore.endTurn(1);

    const after = get(gameStore)?.battles;
    expect(after).toHaveLength(1);
    expect(after?.[0].dbRowId).toBe(3);
    expect(after?.[0].read).toBe(false);
  });

  it('marks all battles as read and preserves across load()', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(
      makeState([makeBattle(1), makeBattle(2), makeBattle(3)])
    );
    await gameStore.load(1);

    [1, 2, 3].forEach((id) => gameStore.markBattleRead(id));
    expect(get(gameStore)?.battles?.every((b) => b.read === true)).toBe(true);

    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(
      makeState([makeBattle(1), makeBattle(2), makeBattle(3)])
    );
    await gameStore.load(1);

    expect(get(gameStore)?.battles?.every((b) => b.read === true)).toBe(true);
  });

  it('preserves observed and partialObservation flags after load()', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(
      makeState([
        { ...makeBattle(1), observed: true, partialObservation: true },
        { ...makeBattle(2), observed: true, partialObservation: false },
      ])
    );
    await gameStore.load(1);

    // Both observed flags should be present
    const battles = get(gameStore)?.battles;
    expect(battles?.[0].observed).toBe(true);
    expect(battles?.[0].partialObservation).toBe(true);
    expect(battles?.[1].observed).toBe(true);
    expect(battles?.[1].partialObservation).toBe(false);

    // Mark battle 1 as read
    gameStore.markBattleRead(1);

    // Reload — should preserve both read and observed flags
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(
      makeState([
        { ...makeBattle(1), observed: true, partialObservation: true },
        { ...makeBattle(2), observed: true, partialObservation: false },
      ])
    );
    await gameStore.load(1);

    const after = get(gameStore)?.battles;
    expect(after?.[0].observed).toBe(true);
    expect(after?.[0].partialObservation).toBe(true);
    expect(after?.[0].read).toBe(true);
    expect(after?.[1].observed).toBe(true);
    expect(after?.[1].partialObservation).toBe(false);
    expect(after?.[1].read).toBe(false);
  });
});

describe('pending treaty offers', () => {
  it('exposes paused offers after endTurn and clears them after resolving', async () => {
    const paused = makeGameState({});
    paused.pendingTreatyOffers = [
      {
        id: 5,
        proposerId: 2,
        proposerName: 'AI Player',
        treatyType: 'non_aggression',
        informational: false,
        cancelsAttacks: true,
        attackOrdersToCancel: 1,
        sweeteners: { credits: 0, techIds: [], planetIds: [] },
        sweetenerValue: 0,
        recipientStanding: 0,
        proposerStanding: 0,
        standingGap: 10,
        proposerAssets: { credits: 0, techs: [], planets: [], recipientIncome: 0 },
        playerAssets: { credits: 0, techs: [], planets: [], recipientIncome: 0 },
        counterAttempted: false,
        canCounter: true,
        counterTreatyOptions: ['non_aggression'],
      },
    ];
    vi.mocked(api.nextTurn).mockResolvedValueOnce(paused);
    await gameStore.endTurn(1);
    expect(get(pendingTreatyOffers)).toHaveLength(1);

    const resolved = makeGameState({});
    resolved.turn = 1;
    resolved.pendingTreatyOffers = [];
    vi.mocked(api.resolveTreatyOffer).mockResolvedValueOnce(resolved);
    await gameStore.resolveTreatyOffer(1, 5, 'accept');

    expect(api.resolveTreatyOffer).toHaveBeenCalledWith({
      currentPlayer: 1,
      offerId: 5,
      action: 'accept',
    });
    expect(get(pendingTreatyOffers)).toEqual([]);
    expect(get(gameStore)?.turn).toBe(1);
  });
});

describe('trade technology research state', () => {
  it('records accepted technologies, but not rejected ones', async () => {
    const state = makeGameState({});
    state.diplomaticStates = [
      { opponentId: 2, standing: 0, state: 'peace', techsShared: [], opponentTechIds: [42] },
    ] as GameStateResponse['diplomaticStates'];
    state.research.researchedTechIds = [1];
    state.research.researchedTechNames = ['Existing'];
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(state);
    await gameStore.load(1);

    const result = {
      accepted: false,
      techRequested: 'Computing',
      techOffered: 'Existing',
      standingDelta: 0,
      opponentStandingDelta: 0,
      creditsSpent: 0,
    };
    gameStore.applyTradeResult(2, result, 42, 1);
    expect(get(researchState).researchedTechIds).toEqual([1]);
    expect(get(researchState).researchedTechNames).toEqual(['Existing']);
    gameStore.applyTradeResult(2, { ...result, accepted: true }, 42, 1);
    expect(get(researchState).researchedTechIds).toEqual([1, 42]);
    expect(get(researchState).researchedTechNames).toEqual(['Existing', 'Computing']);
    gameStore.applyTradeResult(2, { ...result, accepted: true }, 42, 1);
    expect(get(researchState).researchedTechIds).toEqual([1, 42]);
    expect(get(researchState).researchedTechNames).toEqual(['Existing', 'Computing']);
  });
});

describe('governor tutorial reset on new galaxy', () => {
  it('writes tutorial seen=false after a new galaxy is created', async () => {
    localStorage.setItem('mooo_governor_tutorial_v1', 'true');
    vi.mocked(api.newGalaxy).mockResolvedValueOnce(makeGameState({}));

    await gameStore.newGalaxy(10, 2, 1);

    expect(localStorage.getItem('mooo_governor_tutorial_v1')).toBe('false');
  });
});
