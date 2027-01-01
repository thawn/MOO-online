import { describe, it, expect, beforeEach, vi } from 'vitest';
import { get } from 'svelte/store';
import type { GameSnapshot, GameStateResponse } from '@mooo/shared';
import { REPLAY_VERSION, RUNTIME_TABLES } from '@mooo/shared';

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
    importGame: vi.fn(),
    storeUserInput: vi.fn(),
    nextTurn: vi.fn(),
    newGalaxy: vi.fn(),
  },
}));

import { api } from '../../../api/client.js';
import { gameState } from '../../../stores/gameState.js';
import { replayStore } from '../../../stores/replayState.js';
import { goToReplayTurn, stepReplay } from '../replayController.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function snapshot(turn: number): GameSnapshot {
  return {
    version: REPLAY_VERSION,
    turn,
    ...Object.fromEntries(RUNTIME_TABLES.map((table) => [table, []])),
  } as GameSnapshot;
}

function stateAtTurn(turn: number): GameStateResponse {
  return {
    message: 'ok',
    gameId: 1,
    stars: [],
    planets: { owned: {}, explored: {} },
    players: { player: {}, opponents: {} },
    ships: { own: [], detected: [], spotted: [] },
    research: {} as never,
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
    turn,
    battles: [],
  } as unknown as GameStateResponse;
}

describe('replay controller', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    gameState.set(null);
    replayStore.deactivate();
    replayStore.loadSnapshots([snapshot(0), snapshot(1)]);
    vi.mocked(api.importGame).mockResolvedValue(undefined as never);
  });

  it('ignores an older snapshot response that finishes last', async () => {
    const first = deferred<GameStateResponse>();
    const second = deferred<GameStateResponse>();
    vi.mocked(api.getPlayerGameData)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const p0 = goToReplayTurn(0, 'manual');
    const p1 = goToReplayTurn(1, 'manual');
    await vi.waitFor(() => expect(api.getPlayerGameData).toHaveBeenCalledTimes(2));

    second.resolve(stateAtTurn(1));
    await p1;
    first.resolve(stateAtTurn(0));
    await p0;

    expect(get(replayStore).currentTurnIndex).toBe(1);
    expect(get(gameState)?.turn).toBe(1);
  });

  it('automatic turn loading does not trigger the user pause state', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValue(stateAtTurn(1));
    replayStore.play();

    await goToReplayTurn(1, 'auto');

    expect(get(replayStore).playing).toBe(true);
    expect(get(replayStore).userPaused).toBe(false);

    vi.mocked(api.getPlayerGameData).mockResolvedValue(stateAtTurn(0));
    await stepReplay(-1);

    expect(get(replayStore).playing).toBe(false);
    expect(get(replayStore).userPaused).toBe(true);
  });
});
