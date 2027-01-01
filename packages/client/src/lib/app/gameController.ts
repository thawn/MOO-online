import { get } from 'svelte/store';
import type {
  AcceptTreatyCounterOfferRequest,
  BreakTreatyRequest,
  BreakTributeRequest,
  CounterTreatyOffer,
  GameSnapshot,
  GameStateResponse,
  OfferTreatyRequest,
  OfferTributeRequest,
  ResolveTreatyOfferRequest,
  SendGiftRequest,
  TradeTechRequest,
} from '@mooo/shared';
import { isValidGameSnapshot } from '@mooo/shared';
import { api } from '../../api/client.js';
import { resetGovernorTutorialSeen } from '../governorTutorial.js';
import {
  beginGameStateRequest,
  commitGameState,
  invalidateGameStateRequests,
} from '../../stores/gameState.js';
import {
  clearPendingInput,
  getPendingInput,
  hasPendingInput,
  syncPendingInputContext,
} from '../../stores/pendingInput.js';
import { clearSelectedPlanets } from '../../stores/localViewState.js';
import { currentPlayerId, persistPlayerId } from '../../stores/sessionState.js';
import { replayStore } from '../../stores/replayState.js';

let taskQueue: Promise<unknown> = Promise.resolve();

function commitLiveState(
  request: ReturnType<typeof beginGameStateRequest>,
  data: GameStateResponse
): boolean {
  if (get(replayStore).active) return false;
  return commitGameState(request, data);
}

function enqueueGameTask<T>(task: () => Promise<T>): Promise<T> {
  const run = taskQueue.then(task, task);
  taskQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function fetchLiveGame(currentPlayer: number, commit = true): Promise<GameStateResponse> {
  const request = beginGameStateRequest('live');
  const data = await api.getPlayerGameData(currentPlayer);
  syncPendingInputContext(data, currentPlayer);
  if (commit) commitLiveState(request, data);
  return data;
}

export function loadGame(currentPlayer: number): Promise<void> {
  return enqueueGameTask(async () => {
    await fetchLiveGame(currentPlayer);
  });
}

export function reloadGameData(currentPlayer: number): Promise<void> {
  return loadGame(currentPlayer);
}

export function newGalaxy(
  numStars: number,
  numPlayers: number | undefined,
  currentPlayer: number,
  speciesNames?: string[],
  galaxyAge?: string,
  avgPlanetsPerStar?: number,
  difficulties?: Parameters<typeof api.newGalaxy>[6],
  mode?: string
): Promise<void> {
  return enqueueGameTask(async () => {
    clearPendingInput();
    clearSelectedPlanets();
    const request = beginGameStateRequest('live');
    const data = await api.newGalaxy(
      numStars,
      numPlayers,
      currentPlayer,
      speciesNames,
      galaxyAge,
      avgPlanetsPerStar,
      difficulties,
      mode
    );
    resetGovernorTutorialSeen();
    const playerId = Number(Object.keys(data.players.player)[0]);
    if (!Number.isNaN(playerId)) {
      currentPlayerId.set(playerId);
      persistPlayerId(playerId);
      syncPendingInputContext(data, playerId);
    }
    commitLiveState(request, data);
  });
}

export function endTurn(currentPlayer: number): Promise<void> {
  return enqueueGameTask(async () => {
    let pending = getPendingInput();
    if (hasPendingInput(pending)) {
      const current = await api.getPlayerGameData(currentPlayer);
      if (!syncPendingInputContext(current, currentPlayer)) {
        throw new Error('Unable to verify pending input context');
      }
      pending = getPendingInput();
    }
    if (hasPendingInput(pending)) {
      await api.storeUserInput({ currentPlayer, ...pending });
      clearPendingInput();
    }
    const request = beginGameStateRequest('live');
    const data = await api.nextTurn(currentPlayer);
    syncPendingInputContext(data, currentPlayer);
    commitLiveState(request, data);
  });
}

function defaultCounter(): CounterTreatyOffer {
  return {
    treatyType: 'non_aggression',
    sweeteners: { credits: 0, techIds: [], planetIds: [] },
    playerSweeteners: { credits: 0, techIds: [], planetIds: [] },
  };
}

export function resolveTreatyOffer(
  currentPlayer: number,
  offerId: number,
  action: 'accept' | 'decline' | 'acknowledge' | 'counter',
  counter?: CounterTreatyOffer
): Promise<void> {
  return enqueueGameTask(async () => {
    const request: ResolveTreatyOfferRequest =
      action === 'counter'
        ? { currentPlayer, offerId, action: 'counter', counter: counter ?? defaultCounter() }
        : { currentPlayer, offerId, action };
    const stateRequest = beginGameStateRequest('live');
    const data = await api.resolveTreatyOffer(request);
    syncPendingInputContext(data, currentPlayer);
    commitLiveState(stateRequest, data);
  });
}

export function loadReplaySnapshot(
  snapshot: GameSnapshot,
  playerId: number,
  request = beginGameStateRequest('replay')
): Promise<boolean> {
  return (async () => {
    if (!isValidGameSnapshot(snapshot)) {
      throw new Error('Invalid replay snapshot');
    }
    clearPendingInput();
    await api.importGame(snapshot);
    const data = await api.getPlayerGameData(playerId);
    syncPendingInputContext(data, playerId);
    return commitGameState(request, data);
  })();
}

export function deactivateReplayAndLoad(currentPlayer: number): Promise<void> {
  invalidateGameStateRequests();
  return loadGame(currentPlayer);
}

function mutateAndReload<T>(currentPlayer: number, call: () => Promise<T>): Promise<T> {
  return enqueueGameTask(async () => {
    const result = await call();
    await fetchLiveGame(currentPlayer);
    return result;
  });
}

export function sendGift(currentPlayer: number, request: Omit<SendGiftRequest, 'currentPlayer'>) {
  return mutateAndReload(currentPlayer, () => api.sendGift({ currentPlayer, ...request }));
}

export function offerTreaty(
  currentPlayer: number,
  request: Omit<OfferTreatyRequest, 'currentPlayer'>
) {
  return mutateAndReload(currentPlayer, () => api.offerTreaty({ currentPlayer, ...request }));
}

export function tradeTech(currentPlayer: number, request: Omit<TradeTechRequest, 'currentPlayer'>) {
  return mutateAndReload(currentPlayer, () => api.tradeTech({ currentPlayer, ...request }));
}

export function offerTribute(
  currentPlayer: number,
  request: Omit<OfferTributeRequest, 'currentPlayer'>
) {
  return mutateAndReload(currentPlayer, () => api.offerTribute({ currentPlayer, ...request }));
}

export function breakTribute(
  currentPlayer: number,
  request: Omit<BreakTributeRequest, 'currentPlayer'>
) {
  return mutateAndReload(currentPlayer, () => api.breakTribute({ currentPlayer, ...request }));
}

export function acceptTreatyCounterOffer(
  currentPlayer: number,
  request: Omit<AcceptTreatyCounterOfferRequest, 'currentPlayer'>
) {
  return mutateAndReload(currentPlayer, () =>
    api.acceptTreatyCounterOffer({ currentPlayer, ...request })
  );
}

export function breakTreaty(
  currentPlayer: number,
  request: Omit<BreakTreatyRequest, 'currentPlayer'>
) {
  return mutateAndReload(currentPlayer, () => api.breakTreaty({ currentPlayer, ...request }));
}
