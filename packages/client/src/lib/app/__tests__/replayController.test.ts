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
    sendGift: vi.fn(),
  },
}));

import { api } from '../../../api/client.js';
import { beginGameStateRequest, commitGameState, gameState } from '../../../stores/gameState.js';
import { replayStore } from '../../../stores/replayState.js';
import { activePlayerId, currentPlayerId } from '../../../stores/sessionState.js';
import {
  getPendingInput,
  queuePlanetUpdate,
  syncPendingInputContext,
} from '../../../stores/pendingInput.js';
import { loadReplaySnapshot, loadGame, sendGift } from '../gameController.js';
import {
  changeReplayViewPlayer,
  deactivateReplay,
  goToReplayTurn,
  startReplay,
  stepReplay,
  toggleReplayPlayback,
} from '../replayController.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function snapshot(turn: number, playerIds: number[] = [1]): GameSnapshot {
  return {
    version: REPLAY_VERSION,
    turn,
    ...Object.fromEntries(RUNTIME_TABLES.map((table) => [table, []])),
    players: playerIds.map((id) => ({ id, name: `P${id}` })),
  } as GameSnapshot;
}

function stateAtTurn(turn: number, playerId = 1): GameStateResponse {
  return {
    message: 'ok',
    gameId: 1,
    stars: [],
    planets: { owned: {}, explored: {} },
    players: {
      player: { [String(playerId)]: { id: playerId } },
      opponents: {},
    },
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
    vi.resetAllMocks();
    gameState.set(null);
    currentPlayerId.set(1);
    replayStore.deactivate();
    replayStore.loadSnapshots([snapshot(0), snapshot(1)]);
    vi.mocked(api.importGame).mockResolvedValue(undefined as never);
    vi.mocked(api.getPlayerGameData).mockResolvedValue(stateAtTurn(0));
  });

  it('skips a stale queued snapshot load before side effects', async () => {
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(stateAtTurn(1));

    const p0 = goToReplayTurn(0, 'manual');
    const p1 = goToReplayTurn(1, 'manual');
    const [r0, r1] = await Promise.all([p0, p1]);

    expect(r0).toBe(false);
    expect(r1).toBe(true);
    expect(api.importGame).toHaveBeenCalledTimes(1);
    expect(api.getPlayerGameData).toHaveBeenCalledTimes(1);
    expect(api.getPlayerGameData).toHaveBeenCalledWith(1);
    expect(get(replayStore).currentTurnIndex).toBe(1);
    expect(get(gameState)?.turn).toBe(1);
  });

  it('does not touch pending input or import for an already stale request', async () => {
    localStorage.setItem(
      'mooo_pending_input',
      JSON.stringify({ planets: { '1': { name: 'Home' } } })
    );
    const staleRequest = beginGameStateRequest('replay');
    beginGameStateRequest('replay');

    const loaded = await loadReplaySnapshot(snapshot(0), 1, staleRequest);

    expect(loaded).toBe(false);
    expect(api.importGame).not.toHaveBeenCalled();
    expect(api.getPlayerGameData).not.toHaveBeenCalled();
    expect(getPendingInput()).toEqual({ planets: { '1': { name: 'Home' } } });
  });

  it('does not sync pending input context for a stale replay response after a newer commit', async () => {
    const oldResponse = deferred<GameStateResponse>();
    vi.mocked(api.getPlayerGameData).mockReturnValueOnce(oldResponse.promise);

    const oldRequest = beginGameStateRequest('replay');
    const loadPromise = loadReplaySnapshot(snapshot(0), 1, oldRequest);
    await vi.waitFor(() => expect(api.getPlayerGameData).toHaveBeenCalledTimes(1));

    const newerRequest = beginGameStateRequest('replay');
    const newerState = stateAtTurn(5, 2);
    commitGameState(newerRequest, newerState);
    syncPendingInputContext(newerState, 2);
    queuePlanetUpdate(1, 'name', 'Newer Turn Edit');

    oldResponse.resolve(stateAtTurn(1, 1));
    await loadPromise;

    expect(getPendingInput()).toEqual({ planets: { '1': { name: 'Newer Turn Edit' } } });
    expect(localStorage.getItem('mooo_pending_input_context')).toBe(
      JSON.stringify({ gameId: 1, playerId: 2, turn: 5 })
    );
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

  it('initializes replay from the first replay player without changing the live player', async () => {
    currentPlayerId.set(4);
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(stateAtTurn(0, 7));

    const loaded = await startReplay([snapshot(0, [7, 8]), snapshot(1, [7, 8])], 4);

    expect(loaded).toBe(true);
    expect(api.getPlayerGameData).toHaveBeenCalledWith(7);
    expect(get(replayStore).viewPlayerId).toBe(7);
    expect(get(activePlayerId)).toBe(7);
    expect(get(currentPlayerId)).toBe(4);
  });

  it('reloads the snapshot for the replay view player when switched', async () => {
    vi.mocked(api.getPlayerGameData)
      .mockResolvedValueOnce(stateAtTurn(0, 1))
      .mockResolvedValueOnce(stateAtTurn(0, 2));
    await goToReplayTurn(0, 'manual');

    await changeReplayViewPlayer(2);

    expect(get(replayStore).viewPlayerId).toBe(2);
    expect(api.getPlayerGameData).toHaveBeenLastCalledWith(2);
    expect(get(activePlayerId)).toBe(2);
  });

  it('restores the original live player when exiting replay', async () => {
    currentPlayerId.set(3);
    vi.mocked(api.getPlayerGameData)
      .mockResolvedValueOnce(stateAtTurn(0, 1))
      .mockResolvedValueOnce(stateAtTurn(4, 3));
    await goToReplayTurn(0, 'manual');

    await deactivateReplay(3);

    expect(get(replayStore).active).toBe(false);
    expect(api.getPlayerGameData).toHaveBeenLastCalledWith(3);
    expect(get(activePlayerId)).toBe(3);
    expect(get(currentPlayerId)).toBe(3);
  });

  it('pause invalidates an in-flight automatic load and keeps the current turn', async () => {
    const inFlight = deferred<GameStateResponse>();
    vi.mocked(api.getPlayerGameData).mockReturnValueOnce(inFlight.promise);
    replayStore.play();

    const loadPromise = goToReplayTurn(1, 'auto');
    await vi.waitFor(() => expect(api.getPlayerGameData).toHaveBeenCalledTimes(1));

    toggleReplayPlayback();
    expect(get(replayStore).playing).toBe(false);
    expect(get(replayStore).userPaused).toBe(true);

    inFlight.resolve(stateAtTurn(1));
    const loaded = await loadPromise;

    expect(loaded).toBe(false);
    expect(get(replayStore).currentTurnIndex).toBe(0);
    expect(get(gameState)).toBeNull();
  });

  it('exiting replay while a load is in flight does not commit the stale snapshot', async () => {
    currentPlayerId.set(3);
    const importGate = deferred<{ ok: boolean }>();
    vi.mocked(api.importGame).mockReturnValueOnce(importGate.promise);
    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(stateAtTurn(9, 3));

    const loadPromise = goToReplayTurn(1, 'manual');
    await vi.waitFor(() => expect(api.importGame).toHaveBeenCalledTimes(1));

    const exitPromise = deactivateReplay(3);
    importGate.resolve({ ok: true });
    const loaded = await loadPromise;
    await exitPromise;

    expect(loaded).toBe(false);
    expect(api.getPlayerGameData).toHaveBeenCalledTimes(1);
    expect(api.getPlayerGameData).toHaveBeenCalledWith(3);
    expect(get(gameState)?.turn).toBe(9);
    expect(get(replayStore).active).toBe(false);
  });

  it('failed initial replay load deactivates replay and keeps prior live state and player', async () => {
    currentPlayerId.set(3);
    commitGameState(beginGameStateRequest('live'), stateAtTurn(4, 3));

    vi.mocked(api.importGame).mockRejectedValueOnce(new Error('Invalid snapshot'));
    await expect(startReplay([snapshot(0, [7])], 3)).rejects.toThrow('Invalid snapshot');

    expect(get(replayStore).active).toBe(false);
    expect(get(gameState)?.turn).toBe(4);
    expect(get(currentPlayerId)).toBe(3);
    expect(get(activePlayerId)).toBe(3);
  });

  it('skips live fetch work while replay is active so replay responses stay current', async () => {
    const replayResponse = deferred<GameStateResponse>();
    vi.mocked(api.getPlayerGameData).mockReturnValueOnce(replayResponse.promise);
    vi.mocked(api.sendGift).mockResolvedValue({ standingDelta: 0 } as never);

    const replayLoad = goToReplayTurn(1, 'manual');
    await vi.waitFor(() => expect(api.getPlayerGameData).toHaveBeenCalledTimes(1));

    const liveMutation = sendGift(1, {
      opponentId: 2,
      sweeteners: { credits: 10, techIds: [], planetIds: [] },
    });
    const liveLoad = loadGame(1);

    replayResponse.resolve(stateAtTurn(1));
    await Promise.all([replayLoad, liveMutation, liveLoad]);

    expect(get(gameState)?.turn).toBe(1);
    expect(api.getPlayerGameData).toHaveBeenCalledTimes(1);
    expect(api.getPlayerGameData).toHaveBeenCalledWith(1);
  });
});
