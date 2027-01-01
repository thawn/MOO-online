import { describe, it, expect } from 'vitest';
import { makeShip } from './fixtures.js';
import { canCancelTransit } from '../shipPanelUtils.js';
import type { LocationType } from '@mooo/shared';

describe('canCancelTransit', () => {
  it('returns false when ship not owned by current player', () => {
    const ship = makeShip({ owner_id: 2 });
    expect(canCancelTransit(ship, 1, false)).toBe(false);
  });

  it('returns false when ship not in transit', () => {
    const ship = makeShip({ owner_id: 1, location_type: 'star' as LocationType });
    expect(canCancelTransit(ship, 1, false)).toBe(false);
  });

  it('returns true when ship is transit and dispatched this turn', () => {
    const ship = makeShip({
      owner_id: 1,
      location_type: 'transit' as LocationType,
      dispatched_this_turn: 1,
    });
    expect(canCancelTransit(ship, 1, false)).toBe(true);
  });

  it('returns true when ship is transit and canRedirect is true', () => {
    const ship = makeShip({
      owner_id: 1,
      location_type: 'transit' as LocationType,
      dispatched_this_turn: 0,
    });
    expect(canCancelTransit(ship, 1, true)).toBe(true);
  });

  it('returns false when ship is transit but not dispatched and cannot redirect', () => {
    const ship = makeShip({
      owner_id: 1,
      location_type: 'transit' as LocationType,
      dispatched_this_turn: 0,
    });
    expect(canCancelTransit(ship, 1, false)).toBe(false);
  });
});
