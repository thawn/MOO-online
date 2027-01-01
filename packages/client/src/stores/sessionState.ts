import { derived, writable } from 'svelte/store';
import { replayStore } from './replayState.js';

const PLAYER_ID_KEY = 'mooo_current_player_id';

function loadPersistedPlayerId(): number {
  try {
    const raw = localStorage.getItem(PLAYER_ID_KEY);
    if (raw) {
      const parsed = parseInt(raw, 10);
      if (!isNaN(parsed)) return parsed;
    }
  } catch {
    /* ignore */
  }
  return 1;
}

export function persistPlayerId(id: number) {
  try {
    localStorage.setItem(PLAYER_ID_KEY, String(id));
  } catch {
    /* ignore */
  }
}

export const currentPlayerId = writable<number>(loadPersistedPlayerId());

/** Player id used by view models: replay view player while replay is active. */
export const activePlayerId = derived([currentPlayerId, replayStore], ([$livePlayerId, $replay]) =>
  $replay.active ? $replay.viewPlayerId : $livePlayerId
);
