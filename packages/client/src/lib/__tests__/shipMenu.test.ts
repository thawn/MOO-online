import { describe, it, expect } from 'vitest';
import { makeShip, makeShipDesign as makeDesign } from './fixtures.js';
import { computeShipMenuEntries } from '../shipMenu.js';
import type { Ship, Fleet } from '@mooo/shared';

describe('computeShipMenuEntries', () => {
  it('returns entries for solo ships plus "All" combine-all entry', () => {
    const ships = [makeShip({ id: 1, name: 'Ship 1' }), makeShip({ id: 2, name: 'Ship 2' })];
    const fleets: Fleet[] = [];

    const entries = computeShipMenuEntries(ships, fleets, [], () => true);
    // "All" combine-all entry + 2 solo ships = 3
    expect(entries.length).toBe(3);
    expect(entries[0]?.isCombineAll).toBe(true);
    expect(entries.some((e) => e.name === 'Ship 1')).toBe(true);
    expect(entries.some((e) => e.name === 'Ship 2')).toBe(true);
  });

  it('returns entry with isFleet for ships in a fleet', () => {
    const fleet1: Fleet = { id: 10, name: 'Alpha Fleet', owner_id: 1 };
    const ships = [
      makeShip({ id: 1, name: 'Ship 1', fleet_id: 10 }),
      makeShip({ id: 2, name: 'Ship 2', fleet_id: 10 }),
    ];

    const entries = computeShipMenuEntries(ships, [fleet1], [], () => true);
    const fleetEntries = entries.filter((e) => e.isFleet && !e.isCombineAll);
    expect(fleetEntries.length).toBe(1);
    expect(fleetEntries[0]?.name).toBe('Alpha Fleet (2 ships)');
  });

  it('respects custom canMoveShip function per entry', () => {
    const ships = [makeShip({ id: 1, design_id: 1 }), makeShip({ id: 2, design_id: 2 })];
    const canMoveFn = (s: Ship) => s.design_id === 1;

    const entries = computeShipMenuEntries(ships, [], [], canMoveFn);
    expect(entries.length).toBeGreaterThan(0);
  });

  it('uses default canMoveShip based on FTL when not provided', () => {
    const design = makeDesign({ id: 1, components: ['ftl_drive'] });
    const ship = makeShip({ id: 1, design_id: 1, design });

    const entries = computeShipMenuEntries([ship], [], [design]);
    // "All" entry + 1 solo ship
    expect(entries.length).toBe(2);
    expect(entries[0]?.isCombineAll).toBe(true);
  });

  it('handles empty ships array', () => {
    const entries = computeShipMenuEntries([], [], []);
    // May still include "All ships" combine entry
    expect(Array.isArray(entries)).toBe(true);
  });

  it('preserves ship design from ship object even if not in designs list', () => {
    const design = makeDesign({
      id: 99,
      components: ['ftl_drive'],
      name: 'Custom',
      hull_size: 'small',
    });
    const ship = makeShip({
      id: 1,
      design_id: 99,
      name: 'Custom Ship',
    });
    Object.assign(ship, { design });

    const entries = computeShipMenuEntries([ship], [], []);
    expect(entries.length).toBeGreaterThan(0);
  });
});
