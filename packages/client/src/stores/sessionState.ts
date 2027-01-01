import { writable } from 'svelte/store';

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
