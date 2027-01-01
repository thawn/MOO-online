import { get } from 'svelte/store';
import type { GameSnapshot } from '@mooo/shared';
import { beginGameStateRequest, invalidateGameStateRequests } from '../../stores/gameState.js';
import { replayStore } from '../../stores/replayState.js';
import { deactivateReplayAndLoad, loadReplaySnapshot } from './gameController.js';

export type ReplayNavigationReason = 'manual' | 'auto';

function currentPlayerViewId(): number {
  return get(replayStore).viewPlayerId;
}

async function loadTurn(index: number, reason: ReplayNavigationReason): Promise<boolean> {
  const state = get(replayStore);
  const snapshot = state.snapshots[index];
  if (!snapshot) return false;
  if (reason === 'manual' && state.playing) {
    replayStore.pause();
  }
  const request = beginGameStateRequest('replay');
  const loaded = await loadReplaySnapshot(snapshot, currentPlayerViewId(), request);
  if (loaded) {
    replayStore.goTo(index);
  }
  return loaded;
}

export function goToReplayTurn(
  index: number,
  reason: ReplayNavigationReason = 'manual'
): Promise<boolean> {
  return loadTurn(index, reason);
}

export function stepReplay(
  direction: -1 | 1,
  currentIndex = get(replayStore).currentTurnIndex
): Promise<boolean> {
  const state = get(replayStore);
  const maxIndex = Math.max(0, state.snapshots.length - 1);
  const nextIndex = Math.max(0, Math.min(maxIndex, currentIndex + direction));
  if (nextIndex === currentIndex) return Promise.resolve(false);
  return goToReplayTurn(nextIndex, 'manual');
}

export function toggleReplayPlayback(): Promise<boolean> | void {
  const state = get(replayStore);
  if (state.playing) {
    invalidateGameStateRequests();
    replayStore.pause();
    return;
  }
  replayStore.play();
  if (state.currentTurnIndex >= Math.max(0, state.snapshots.length - 1)) {
    return goToReplayTurn(0, 'auto');
  }
}

export function advanceReplayAutomatically(): Promise<boolean> | void {
  const state = get(replayStore);
  if (!state.playing) return;
  const nextIndex = state.currentTurnIndex + 1;
  if (nextIndex >= state.snapshots.length) {
    replayStore.stopPlayback();
    return;
  }
  return goToReplayTurn(nextIndex, 'auto');
}

export function setReplaySpeed(speed: number) {
  replayStore.setSpeed(speed);
}

export function changeReplayViewPlayer(playerId: number): Promise<boolean> {
  replayStore.setViewPlayer(playerId);
  return loadTurn(get(replayStore).currentTurnIndex, 'manual');
}

export async function deactivateReplay(currentPlayer: number): Promise<void> {
  invalidateGameStateRequests();
  replayStore.deactivate();
  await deactivateReplayAndLoad(currentPlayer);
}

export function loadReplaySnapshots(snapshots: GameSnapshot[]) {
  replayStore.loadSnapshots(snapshots);
}

/**
 * Activate replay and load its first snapshot for the first replay player.
 * On initial load failure, deactivate replay so the prior live state and live
 * player identity remain in place.
 */
export async function startReplay(
  snapshots: GameSnapshot[],
  _livePlayerId: number
): Promise<boolean> {
  loadReplaySnapshots(snapshots);
  try {
    const loaded = await goToReplayTurn(0, 'manual');
    if (!loaded) throw new Error('Failed to load replay snapshot');
    return true;
  } catch (err) {
    invalidateGameStateRequests();
    replayStore.deactivate();
    throw err;
  }
}
