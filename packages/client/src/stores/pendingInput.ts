import { writable } from 'svelte/store';
import { USER_WRITABLE_COLUMNS } from '@mooo/shared';
import type { GameStateResponse, StoreUserInputRequest } from '@mooo/shared';

const STORAGE_KEY = 'mooo_pending_input';
const INPUT_CONTEXT_KEY = 'mooo_pending_input_context';

export type PendingPlanetUpdates = Record<string, Record<string, string | number>>;
type PendingStarUpdates = Record<string, Record<string, string>>;
type PendingShipUpdates = Record<string, Record<string, string | number | boolean>>;

export type PendingUserInput = Omit<StoreUserInputRequest, 'currentPlayer'>;

export function getPendingInput(): PendingUserInput {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? toPendingUserInput(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export const pendingPlanetUpdates = writable<PendingPlanetUpdates>(getPendingInput().planets ?? {});

function toPendingUserInput(data: Record<string, unknown>): PendingUserInput {
  const result: PendingUserInput = {};
  if (isPendingTableMap(data.planets, USER_WRITABLE_COLUMNS.planets)) {
    result.planets = data.planets as PendingPlanetUpdates;
  }
  if (isPendingTableMap(data.stars, USER_WRITABLE_COLUMNS.stars)) {
    result.stars = data.stars as PendingStarUpdates;
  }
  if (isPendingTableMap(data.ships, USER_WRITABLE_COLUMNS.ships, true)) {
    result.ships = data.ships as PendingShipUpdates;
  }
  return result;
}

function isPendingTableMap(
  value: unknown,
  allowed: readonly string[],
  allowBoolean?: boolean
): value is Record<string, Record<string, string | number | boolean>> {
  if (!value || typeof value !== 'object') return false;
  const rowUpdates = value as Record<string, unknown>;
  for (const [rowId, cols] of Object.entries(rowUpdates)) {
    if (typeof rowId !== 'string') return false;
    if (!cols || typeof cols !== 'object') return false;
    for (const [column, updateValue] of Object.entries(cols as Record<string, unknown>)) {
      if (!allowed.includes(column)) return false;
      if (
        typeof updateValue !== 'string' &&
        typeof updateValue !== 'number' &&
        !(allowBoolean && typeof updateValue === 'boolean')
      ) {
        return false;
      }
    }
  }
  return true;
}

export function hasPendingInput(pending: PendingUserInput): boolean {
  return (
    Object.keys(pending.planets ?? {}).length > 0 ||
    Object.keys(pending.stars ?? {}).length > 0 ||
    Object.keys(pending.ships ?? {}).length > 0
  );
}

let activeInputContext: string | null = null;

export function syncPendingInputContext(data: GameStateResponse, playerId: number) {
  activeInputContext = JSON.stringify({ gameId: data.gameId, playerId, turn: data.turn });
  return ensureActivePendingInputContext();
}

function ensureActivePendingInputContext() {
  try {
    if (
      activeInputContext !== null &&
      localStorage.getItem(INPUT_CONTEXT_KEY) !== activeInputContext
    ) {
      clearPendingInput();
      localStorage.setItem(INPUT_CONTEXT_KEY, activeInputContext);
    }
    return true;
  } catch {
    return false;
  }
}

function savePendingInput(data: PendingUserInput) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function clearPendingInput() {
  localStorage.removeItem(STORAGE_KEY);
  pendingPlanetUpdates.set({});
}

export function queuePlanetUpdate(
  planetId: number,
  col: (typeof USER_WRITABLE_COLUMNS.planets)[number],
  value: string | number
) {
  if (!ensureActivePendingInputContext()) {
    throw new Error('Unable to verify pending input context');
  }
  const pending = getPendingInput();
  pending.planets ??= {};
  pending.planets[planetId] ??= {};
  pending.planets[planetId][col] = value;
  savePendingInput(pending);
  pendingPlanetUpdates.set(pending.planets);
}

export function queueStarUpdate(
  starId: number,
  col: (typeof USER_WRITABLE_COLUMNS.stars)[number],
  value: string
) {
  if (!ensureActivePendingInputContext()) {
    throw new Error('Unable to verify pending input context');
  }
  const pending = getPendingInput();
  pending.stars ??= {};
  pending.stars[starId] ??= {};
  pending.stars[starId][col] = value;
  savePendingInput(pending);
}

export function queueShipUpdate(
  shipId: number,
  col: (typeof USER_WRITABLE_COLUMNS.ships)[number],
  value: string | boolean
) {
  if (!ensureActivePendingInputContext()) {
    throw new Error('Unable to verify pending input context');
  }
  const pending = getPendingInput();
  pending.ships ??= {};
  pending.ships[shipId] ??= {};
  (pending.ships[shipId] as Record<string, unknown>)[col] = value;
  savePendingInput(pending);
}
