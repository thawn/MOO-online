import { describe, it, expect } from 'vitest';
import { autoFleetName, removeFromFleet } from '../fleet.js';
import type { Ship } from '../../types/ship.js';

describe('autoFleetName', () => {
  it('returns Fleet Alpha for 0', () => {
    expect(autoFleetName(0)).toBe('Fleet Alpha');
  });

  it('returns Fleet Beta for 1', () => {
    expect(autoFleetName(1)).toBe('Fleet Beta');
  });

  it('returns Fleet Omega for 23', () => {
    expect(autoFleetName(23)).toBe('Fleet Omega');
  });

  it('wraps with numeric suffix after Omega', () => {
    expect(autoFleetName(24)).toBe('Fleet 1');
    expect(autoFleetName(25)).toBe('Fleet 2');
  });
});

describe('removeFromFleet', () => {
  it('clears fleet_id on ship copy', () => {
    const ship: Ship = {
      id: 1,
      owner_id: 1,
      design_id: 1,
      name: 'Test',
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      is_stand_down: false,
      dispatched_this_turn: 0,
      fleet_id: 5 as any,
      is_blockading: false,
      origin_x: null,
      origin_y: null,
      star_id: null,
    };

    const result = removeFromFleet(ship);
    expect(result.fleet_id).toBeNull();
    expect(result).not.toBe(ship); // different object
    expect(result.id).toBe(ship.id); // other fields preserved
  });

  it('leaves already-null fleet_id as null', () => {
    const ship: Ship = {
      id: 1,
      owner_id: 1,
      design_id: 1,
      name: 'Test',
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      is_stand_down: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      is_blockading: false,
      origin_x: null,
      origin_y: null,
      star_id: null,
    };

    const result = removeFromFleet(ship);
    expect(result.fleet_id).toBeNull();
  });
});
