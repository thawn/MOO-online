import { describe, it, expect, beforeEach, vi } from 'vitest';
import { get } from 'svelte/store';
import type { GameStateResponse } from '@mooo/shared';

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

vi.mock('../../../api/client.js', () => ({
  api: {
    getPlayerGameData: vi.fn(),
    storeUserInput: vi.fn(),
    nextTurn: vi.fn(),
    newGalaxy: vi.fn(),
    sendGift: vi.fn(),
    offerTreaty: vi.fn(),
    tradeTech: vi.fn(),
    offerTribute: vi.fn(),
    breakTribute: vi.fn(),
    acceptTreatyCounterOffer: vi.fn(),
    breakTreaty: vi.fn(),
    importGame: vi.fn(),
  },
}));

import { api } from '../../../api/client.js';
import { gameState } from '../../../stores/gameState.js';
import { getPendingInput, queuePlanetUpdate } from '../../../stores/pendingInput.js';
import { loadGame, offerTreaty, sendGift, tradeTech } from '../gameController.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function makeState(overrides: Partial<GameStateResponse> = {}): GameStateResponse {
  return {
    message: 'ok',
    gameId: 10,
    stars: [],
    planets: { owned: {}, explored: {} },
    players: {
      player: {
        '1': {
          id: 1,
          name: 'P1',
          color: '#fff',
          species: 'Human',
          credits: 100,
          turn: 0,
        } as never,
      },
      opponents: {},
    },
    ships: { own: [], detected: [], spotted: [] },
    research: {
      points: 0,
      researchPerTurn: 0,
      allocation: {} as never,
      progress: {} as never,
      currentLevels: {} as never,
      maxLevels: {} as never,
      researchedTechIds: [],
      researchedTechNames: [],
      visibleTechs: [],
      categoryTechs: {} as never,
      completedTechs: [],
    },
    diplomaticStates: [],
    config: {
      species: [],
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
    ...overrides,
  } as GameStateResponse;
}

function warState(): GameStateResponse {
  return makeState({
    diplomaticStates: [
      {
        opponentId: 2,
        standing: -50,
        state: 'war',
        treaty: 'war',
        techsShared: [],
        opponentTechIds: [],
      } as never,
    ],
  });
}

function jointResearchState(): GameStateResponse {
  return makeState({
    diplomaticStates: [
      {
        opponentId: 2,
        standing: 10,
        state: 'peace',
        treaty: 'joint_research',
        jointResearchActive: true,
        techsShared: [],
        opponentTechIds: [],
      } as never,
    ],
  });
}

function tradedTechState(): GameStateResponse {
  return makeState({
    research: {
      ...makeState().research,
      researchedTechIds: [42],
      researchedTechNames: ['Computing'],
    } as never,
  });
}

describe('game mutation reloads', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('refreshes complete state for accepted war, joint research, and tech trades', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(makeState());
    await loadGame(1);

    vi.mocked(api.offerTreaty).mockResolvedValueOnce({
      accepted: true,
      treatyType: 'war',
      standingDelta: -20,
    } as never);
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(warState());
    await offerTreaty(1, {
      opponentId: 2,
      treatyType: 'war',
      sweeteners: { credits: 0, techIds: [], planetIds: [] },
    });
    expect(get(gameState)?.diplomaticStates[0].treaty).toBe('war');

    vi.mocked(api.offerTreaty).mockResolvedValueOnce({
      accepted: true,
      treatyType: 'joint_research',
      standingDelta: 5,
    } as never);
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(jointResearchState());
    await offerTreaty(1, {
      opponentId: 2,
      treatyType: 'joint_research',
      sweeteners: { credits: 0, techIds: [], planetIds: [] },
    });
    expect(get(gameState)?.diplomaticStates[0].jointResearchActive).toBe(true);

    vi.mocked(api.tradeTech).mockResolvedValueOnce({
      accepted: true,
      techRequested: 'Computing',
      techOffered: 'Existing',
      standingDelta: 0,
      opponentStandingDelta: 0,
      creditsSpent: 0,
    } as never);
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(tradedTechState());
    await tradeTech(1, { opponentId: 2, techIdWanted: 42, techIdOffered: 1, creditAmount: 0 });
    expect(get(gameState)?.research.researchedTechIds).toEqual([42]);
    expect(api.getPlayerGameData).toHaveBeenCalledTimes(4);
  });

  it('does not apply a response until the complete reload resolves', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(makeState());
    await loadGame(1);

    vi.mocked(api.sendGift).mockResolvedValueOnce({ standingDelta: 10 } as never);
    const reload = deferred<GameStateResponse>();
    vi.mocked(api.getPlayerGameData).mockReturnValueOnce(reload.promise);
    const pending = sendGift(1, {
      opponentId: 2,
      sweeteners: { credits: 0, techIds: [], planetIds: [] },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(get(gameState)?.diplomaticStates).toEqual([]);
    reload.resolve(
      makeState({
        diplomaticStates: [
          { opponentId: 2, standing: 10, state: 'peace', techsShared: [], opponentTechIds: [] },
        ] as never,
      })
    );
    await pending;
    expect(get(gameState)?.diplomaticStates[0].standing).toBe(10);
  });

  it('keeps pending edits across an unrelated same-turn reload', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(makeState());
    await loadGame(1);
    queuePlanetUpdate(1, 'name', 'Home');

    vi.mocked(api.sendGift).mockResolvedValueOnce({ standingDelta: 0 } as never);
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(makeState());
    await sendGift(1, {
      opponentId: 2,
      sweeteners: { credits: 0, techIds: [], planetIds: [] },
    });

    expect(getPendingInput().planets?.['1']?.name).toBe('Home');
  });

  it('discards pending edits when a reload moves to a new turn', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(makeState());
    await loadGame(1);
    queuePlanetUpdate(1, 'name', 'Home');

    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(makeState({ turn: 1 }));
    await loadGame(1);

    expect(getPendingInput()).toEqual({});
  });
});
