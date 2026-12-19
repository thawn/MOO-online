/**
 * Unit tests for shipGrouping.ts — groupShipsByFleet, buildShipMenuEntries, canAllShipsMove.
 */
import { describe, it, expect } from 'vitest';
import { groupShipsByFleet, buildShipMenuEntries, canAllShipsMove } from '../shipGrouping.js';
import type { Ship, Fleet } from '../../types';

function makeShip(overrides: Partial<Ship> = {}): Ship {
  return {
    id: 1,
    name: 'Ship',
    owner_id: 1,
    design_id: 1,
    location_type: 'star',
    location_id: 1,
    dest_star_id: null,
    transit_progress: 0,
    hp: 20,
    max_hp: 20,
    is_retreating: false,
    is_stand_down: false,
    is_blockading: false,
    dispatched_this_turn: 0,
    fleet_id: null,
    origin_x: null,
    origin_y: null,
    ...overrides,
  };
}

function makeFleet(overrides: Partial<Fleet> = {}): Fleet {
  return {
    id: 1,
    name: 'Fleet 1',
    owner_id: 1,
    ...overrides,
  };
}

describe('groupShipsByFleet', () => {
  it('groups ships with fleet_id into fleet groups', () => {
    const ships = [
      makeShip({ id: 1, fleet_id: 1 }),
      makeShip({ id: 2, fleet_id: 1 }),
      makeShip({ id: 3, fleet_id: 2 }),
    ];
    const fleets = [makeFleet({ id: 1, name: 'Alpha' }), makeFleet({ id: 2, name: 'Beta' })];
    const result = groupShipsByFleet(ships, fleets);
    expect(result.fleets).toHaveLength(2);
    expect(result.fleets[0].ships).toHaveLength(2);
    expect(result.fleets[0].fleet.name).toBe('Alpha');
    expect(result.fleets[1].ships).toHaveLength(1);
    expect(result.soloShips).toHaveLength(0);
  });

  it('puts ships without fleet_id in soloShips', () => {
    const ships = [makeShip({ id: 1, fleet_id: null }), makeShip({ id: 2, fleet_id: null })];
    const fleets = [makeFleet({ id: 1 })];
    const result = groupShipsByFleet(ships, fleets);
    expect(result.fleets).toHaveLength(0);
    expect(result.soloShips).toHaveLength(2);
  });

  it('handles mix of fleet and solo ships', () => {
    const ships = [
      makeShip({ id: 1, fleet_id: 1 }),
      makeShip({ id: 2, fleet_id: null }),
      makeShip({ id: 3, fleet_id: 1 }),
    ];
    const fleets = [makeFleet({ id: 1 })];
    const result = groupShipsByFleet(ships, fleets);
    expect(result.fleets).toHaveLength(1);
    expect(result.fleets[0].ships).toHaveLength(2);
    expect(result.soloShips).toHaveLength(1);
  });

  it('excludes empty fleets', () => {
    const ships = [makeShip({ id: 1, fleet_id: 1 })];
    const fleets = [makeFleet({ id: 1 }), makeFleet({ id: 2, name: 'Empty' })];
    const result = groupShipsByFleet(ships, fleets);
    expect(result.fleets).toHaveLength(1);
    expect(result.fleets[0].fleet.name).toBe('Fleet 1');
  });

  it('handles empty ships array', () => {
    const result = groupShipsByFleet([], [makeFleet()]);
    expect(result.fleets).toHaveLength(0);
    expect(result.soloShips).toHaveLength(0);
  });

  it('handles empty fleets array', () => {
    const ships = [makeShip({ id: 1, fleet_id: null })];
    const result = groupShipsByFleet(ships, []);
    expect(result.fleets).toHaveLength(0);
    expect(result.soloShips).toHaveLength(1);
  });

  it('treats ships with an unknown fleet_id as solo ships', () => {
    const ships = [makeShip({ id: 1, fleet_id: 99 })];
    const result = groupShipsByFleet(ships, [makeFleet({ id: 1 })]);
    expect(result.fleets).toHaveLength(0);
    expect(result.soloShips).toHaveLength(1);
    expect(result.soloShips[0].id).toBe(1);
  });
});

describe('buildShipMenuEntries', () => {
  it('creates fleet entries for ships in fleets', () => {
    const ships = [
      makeShip({ id: 1, name: 'Ship1', fleet_id: 1 }),
      makeShip({ id: 2, name: 'Ship2', fleet_id: 1 }),
    ];
    const fleets = [makeFleet({ id: 1, name: 'Alpha' })];
    const entries = buildShipMenuEntries(ships, fleets);
    expect(entries).toHaveLength(1);
    expect(entries[0].isFleet).toBe(true);
    expect(entries[0].name).toBe('Alpha (2 ships)');
    expect(entries[0].fleetShips).toHaveLength(2);
  });

  it('creates individual entries for solo ships', () => {
    const ships = [
      makeShip({ id: 1, name: 'Solo1', fleet_id: null }),
      makeShip({ id: 2, name: 'Solo2', fleet_id: null }),
    ];
    const entries = buildShipMenuEntries(ships, []);
    expect(entries).toHaveLength(2);
    expect(entries[0].isFleet).toBe(false);
    expect(entries[0].name).toBe('Solo1');
    expect(entries[1].name).toBe('Solo2');
  });

  it('singsular for single-ship fleet', () => {
    const ships = [makeShip({ id: 1, name: 'Ship1', fleet_id: 1 })];
    const fleets = [makeFleet({ id: 1, name: 'Bravo' })];
    const entries = buildShipMenuEntries(ships, fleets);
    expect(entries[0].name).toBe('Bravo (1 ship)');
  });

  it('uses fallback fleet name when fleet not in fleets list', () => {
    const ships = [makeShip({ id: 1, name: 'Ship1', fleet_id: 99 })];
    const entries = buildShipMenuEntries(ships, []);
    expect(entries[0].name).toBe('Fleet 99 (1 ship)');
  });

  it('returns fleet entries first then solo entries', () => {
    const ships = [
      makeShip({ id: 1, name: 'Solo', fleet_id: null }),
      makeShip({ id: 2, name: 'FleetShip', fleet_id: 1 }),
    ];
    const fleets = [makeFleet({ id: 1, name: 'Alpha' })];
    const entries = buildShipMenuEntries(ships, fleets);
    expect(entries[0].isFleet).toBe(true);
    expect(entries[1].isFleet).toBe(false);
  });
});

describe('canAllShipsMove', () => {
  it('returns true when all ships can move', () => {
    const ships = [makeShip({ id: 1 }), makeShip({ id: 2 })];
    const result = canAllShipsMove(ships, () => true);
    expect(result).toBe(true);
  });

  it('returns false when any ship cannot move', () => {
    const ships = [makeShip({ id: 1 }), makeShip({ id: 2 })];
    const result = canAllShipsMove(ships, (s) => s.id === 1);
    expect(result).toBe(false);
  });

  it('returns false for empty array', () => {
    const result = canAllShipsMove([], () => true);
    expect(result).toBe(false);
  });

  it('returns true for single movable ship', () => {
    const ships = [makeShip({ id: 1 })];
    const result = canAllShipsMove(ships, () => true);
    expect(result).toBe(true);
  });
});
