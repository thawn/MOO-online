import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import {
  activeShipMove,
  clearShipMove,
  getActiveShipMove,
  getShipMoveIntent,
  shipMoveState,
  startShipMove,
} from '../shipMoveState.js';

describe('shipMoveState', () => {
  beforeEach(() => {
    clearShipMove();
  });

  it('starts with no active intent', () => {
    expect(get(shipMoveState)).toEqual({ intents: {} });
    expect(get(activeShipMove)).toBeNull();
  });

  it('associates a move intent with the ship id', () => {
    startShipMove(42, true);
    expect(get(activeShipMove)).toEqual({ shipId: 42, detachFromFleet: true });
    expect(getShipMoveIntent(42)).toEqual({ detachFromFleet: true });
    expect(getShipMoveIntent(99)).toBeUndefined();
  });

  it('defaults detachFromFleet to false for fleet moves', () => {
    startShipMove(42);
    expect(getActiveShipMove()).toEqual({ shipId: 42, detachFromFleet: false });
  });

  it('replaces the previous intent when starting another ship move', () => {
    startShipMove(42, true);
    startShipMove(7, false);
    expect(get(shipMoveState).intents).toEqual({ 7: { detachFromFleet: false } });
    expect(getActiveShipMove()).toEqual({ shipId: 7, detachFromFleet: false });
  });

  it('clears all intents', () => {
    startShipMove(42, true);
    clearShipMove();
    expect(get(shipMoveState)).toEqual({ intents: {} });
    expect(get(activeShipMove)).toBeNull();
  });
});
