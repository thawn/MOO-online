import { writable } from 'svelte/store';
import type { GameSnapshot } from '@mooo/shared';
import { validateReplayFile } from '@mooo/shared';

export interface ReplayState {
  snapshots: GameSnapshot[];
  currentTurnIndex: number;
  active: boolean;
  viewPlayerId: number;
  speed: number;
  playing: boolean;
  userPaused: boolean;
}

const replayState = writable<ReplayState>({
  snapshots: [],
  currentTurnIndex: 0,
  active: false,
  viewPlayerId: 1,
  speed: 2,
  playing: false,
  userPaused: false,
});

export const replayStore = {
  ...replayState,
  loadSnapshots(snapshots: GameSnapshot[]) {
    const validated = validateReplayFile(snapshots);
    const firstPlayer = validated[0]?.players?.[0] as { id?: number } | undefined;
    replayState.set({
      snapshots: validated,
      currentTurnIndex: 0,
      active: true,
      viewPlayerId: typeof firstPlayer?.id === 'number' ? firstPlayer.id : 1,
      speed: 2,
      playing: false,
      userPaused: false,
    });
  },
  deactivate() {
    replayState.update((state) => ({
      ...state,
      active: false,
      playing: false,
      userPaused: false,
    }));
  },
  goTo(index: number) {
    replayState.update((state) => ({ ...state, currentTurnIndex: index }));
  },
  setSpeed(speed: number) {
    replayState.update((state) => ({ ...state, speed }));
  },
  setViewPlayer(playerId: number) {
    replayState.update((state) => ({ ...state, viewPlayerId: playerId }));
  },
  play() {
    replayState.update((state) => ({ ...state, playing: true, userPaused: false }));
  },
  pause() {
    replayState.update((state) => ({ ...state, playing: false, userPaused: true }));
  },
  stopPlayback() {
    replayState.update((state) => ({ ...state, playing: false }));
  },
};
