import { writable, derived, get } from 'svelte/store';
import type { GameStateResponse, StoreUserInputRequest, PlanetWithStats } from '@mooo/shared';
import { USER_WRITABLE_COLUMNS } from '@mooo/shared';
import { api } from '../api/client.js';
// ---- Constants ----
const STORAGE_KEY = 'mooo_pending_input';
const SELECTED_PLANETS_KEY = 'mooo_selected_planets';

// ---- Core game state store ----

function createGameStore() {
  const { subscribe, set, update } = writable<GameStateResponse | null>(null);

  return {
    subscribe,

    async load(currentPlayer: number) {
      const data = await api.getPlayerGameData(currentPlayer);
      set(data);
    },

    async newGalaxy(
      numStars: number,
      numPlayers: number,
      currentPlayer: number,
      speciesNames?: string[],
    ) {
      clearPendingInput();
      clearSelectedPlanets();
      const data = await api.newGalaxy(numStars, numPlayers, currentPlayer, speciesNames);
      const playerId = Number(Object.keys(data.players.player)[0]);
      if (!isNaN(playerId)) {
        currentPlayerId.set(playerId);
        persistPlayerId(playerId);
      }
      set(data);
    },

    async endTurn(currentPlayer: number) {
      // Submit any pending local changes first, then advance the turn
      const pending = getPendingInput();
      if (Object.keys(pending).length > 0) {
        await api.storeUserInput({ currentPlayer, ...pending });
        clearPendingInput();
      }
      const data = await api.nextTurn(currentPlayer);
      set(data);
    },
  };
}

export const gameStore = createGameStore();

// ---- Derived stores ----

export const stars = derived(gameStore, ($g) => $g?.stars ?? []);
export const ownedPlanets = derived(gameStore, ($g) =>
  Object.values($g?.planets.owned ?? {}),
);
export const exploredPlanets = derived(gameStore, ($g) =>
  Object.values($g?.planets.explored ?? {}),
);
export const currentPlayerData = derived(gameStore, ($g) => {
  if (!$g) return null;
  const entries = Object.values($g.players.player);
  return entries[0] ?? null;
});
export const opponents = derived(gameStore, ($g) =>
  Object.values($g?.players.opponents ?? {}),
);
export const gameConfig = derived(gameStore, ($g) => $g?.config ?? { species: [], planetSpecials: [] });

// ---- Current player ID store (persisted across reloads) ----

const PLAYER_ID_KEY = 'mooo_current_player_id';

function loadPersistedPlayerId(): number {
  try {
    const raw = localStorage.getItem(PLAYER_ID_KEY);
    if (raw) {
      const parsed = parseInt(raw, 10);
      if (!isNaN(parsed)) return parsed;
    }
  } catch { /* ignore */ }
  return 1;
}

function persistPlayerId(id: number) {
  try { localStorage.setItem(PLAYER_ID_KEY, String(id)); } catch { /* ignore */ }
}

export const currentPlayerId = writable<number>(loadPersistedPlayerId());

// ---- Pending input (localStorage) ----

function getPendingInput(): StoreUserInputRequest {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function savePendingInput(data: StoreUserInputRequest) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function clearPendingInput() {
  localStorage.removeItem(STORAGE_KEY);
}

/**
 * Queue a writable column update for a planet.
 * Only columns in USER_WRITABLE_COLUMNS.planets are accepted.
 */
export function queuePlanetUpdate(
  planetId: number,
  col: (typeof USER_WRITABLE_COLUMNS.planets)[number],
  value: string | number,
) {
  const pending = getPendingInput();
  pending.planets ??= {};
  pending.planets[planetId] ??= {};
  pending.planets[planetId][col] = value;
  savePendingInput(pending);
}

/**
 * Queue a writable column update for a star.
 */
export function queueStarUpdate(
  starId: number,
  col: (typeof USER_WRITABLE_COLUMNS.stars)[number],
  value: string,
) {
  const pending = getPendingInput();
  pending.stars ??= {};
  pending.stars[starId] ??= {};
  pending.stars[starId][col] = value;
  savePendingInput(pending);
}

// ---- Selected planet per star (persisted across reloads) ----

function getSelectedPlanets(): Record<number, number> {
  try {
    const raw = localStorage.getItem(SELECTED_PLANETS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function clearSelectedPlanets() {
  localStorage.removeItem(SELECTED_PLANETS_KEY);
}

export function selectPlanet(starId: number, planetId: number) {
  const map = getSelectedPlanets();
  map[starId] = planetId;
  localStorage.setItem(SELECTED_PLANETS_KEY, JSON.stringify(map));
}

export function getSelectedPlanetForStar(starId: number): number | null {
  return getSelectedPlanets()[starId] ?? null;
}
