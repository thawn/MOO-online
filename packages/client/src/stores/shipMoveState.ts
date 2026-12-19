import { writable, derived, get } from 'svelte/store';

export interface ShipMoveIntent {
  detachFromFleet: boolean;
}

export interface ShipMoveState {
  /** Per-ship move intents, keyed by ship id. */
  intents: Record<number, ShipMoveIntent>;
}

export const shipMoveState = writable<ShipMoveState>({ intents: {} });

export const activeShipMove = derived(shipMoveState, ($state) => {
  const ids = Object.keys($state.intents);
  if (ids.length === 0) return null;
  const shipId = Number(ids[0]);
  const intent = $state.intents[shipId];
  if (!intent) return null;
  return { shipId, detachFromFleet: intent.detachFromFleet };
});

export function startShipMove(shipId: number, detachFromFleet = false): void {
  shipMoveState.set({ intents: { [shipId]: { detachFromFleet } } });
}

export function clearShipMove(): void {
  shipMoveState.set({ intents: {} });
}

export function getShipMoveIntent(shipId: number): ShipMoveIntent | undefined {
  return get(shipMoveState).intents[shipId];
}

export function getActiveShipMove(): { shipId: number; detachFromFleet: boolean } | null {
  return get(activeShipMove);
}
