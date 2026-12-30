import { describe, it, expect } from 'vitest';
import {
  computeShipWarpStatus,
  getActiveWarpFields,
  isWarpFieldActiveForShip,
  type WarpDisruptorField,
} from '../warpField.js';
import type { Ship } from '../../types/ship.js';
import type { Star } from '../../types/star.js';

function makeStar(id: number, x: number, y: number): Star {
  return {
    id,
    name: `Star${id}`,
    type: 'yellow',
    x,
    y,
    system_focus: null,
    deployment_target_star_id: null,
    defend_only_owners: '',
  };
}

function makeShip(overrides: Partial<Ship> = {}): Ship {
  return {
    id: 1,
    owner_id: 1,
    design_id: 1,
    name: 'Scout',
    location_type: 'transit',
    location_id: 1,
    star_id: null,
    dest_star_id: 2,
    transit_progress: 0.5,
    origin_x: 0,
    origin_y: 0,
    hp: 10,
    max_hp: 10,
    is_blockading: false,
    is_retreating: false,
    is_stand_down: false,
    dispatched_this_turn: 0,
    fleet_id: null,
    ...overrides,
  };
}

function fieldAt(overrides: Partial<WarpDisruptorField> = {}): WarpDisruptorField {
  return {
    starId: 9,
    x: 0.5,
    y: 0,
    ownerId: 2,
    radius: 0.025,
    slowSpeed: 0.0125,
    ...overrides,
  };
}

const origin = makeStar(1, 0, 0);
const dest = makeStar(2, 1, 0);
const protectedNone = () => false;

describe('isWarpFieldActiveForShip', () => {
  it('applies hostile fields to ships without deep warp bubble', () => {
    const field = fieldAt({ starId: 2 });
    expect(
      isWarpFieldActiveForShip(field, {
        shipOwnerId: 1,
        hasDeepWarpBubble: false,
        destinationStarId: 2,
        isProtected: protectedNone,
      })
    ).toBe(true);
  });

  it('ignores protected owners and the ship owner own field', () => {
    const field = fieldAt();
    expect(
      isWarpFieldActiveForShip(field, {
        shipOwnerId: 1,
        hasDeepWarpBubble: false,
        destinationStarId: 9,
        isProtected: () => true,
      })
    ).toBe(false);
    expect(
      isWarpFieldActiveForShip(field, {
        shipOwnerId: 2,
        hasDeepWarpBubble: false,
        destinationStarId: 9,
        isProtected: protectedNone,
      })
    ).toBe(false);
  });

  it('lets deep warp bubble negate fields at other stars', () => {
    const flybyField = fieldAt({ starId: 9 });
    const destinationField = fieldAt({ starId: 2 });
    const query = {
      shipOwnerId: 1,
      hasDeepWarpBubble: true,
      destinationStarId: 2,
      isProtected: protectedNone,
    };
    expect(isWarpFieldActiveForShip(flybyField, query)).toBe(false);
    expect(isWarpFieldActiveForShip(destinationField, query)).toBe(true);
  });
});

describe('getActiveWarpFields', () => {
  it('returns only active fields for deep warp bubble ships', () => {
    const fields = [fieldAt({ starId: 9 }), fieldAt({ starId: 2 })];
    const active = getActiveWarpFields(fields, {
      shipOwnerId: 1,
      hasDeepWarpBubble: true,
      destinationStarId: 2,
      isProtected: protectedNone,
    });
    expect(active).toHaveLength(1);
    expect(active[0].starId).toBe(2);
  });
});

describe('computeShipWarpStatus', () => {
  it('marks a ship inside an active field as disrupted', () => {
    const status = computeShipWarpStatus(makeShip(), origin, dest, [fieldAt()], {
      hasDeepWarpBubble: false,
      isProtected: protectedNone,
    });
    expect(status).toEqual({
      disrupted: true,
      deepWarpBubbleActive: false,
      redirectBlocked: false,
    });
  });

  it('marks a deep warp bubble ship passing by a field as bubble protected', () => {
    const status = computeShipWarpStatus(makeShip(), origin, dest, [fieldAt({ starId: 9 })], {
      hasDeepWarpBubble: true,
      isProtected: protectedNone,
    });
    expect(status).toEqual({
      disrupted: false,
      deepWarpBubbleActive: true,
      redirectBlocked: false,
    });
  });

  it('still disrupts a deep warp bubble ship ending at the hostile field star', () => {
    const status = computeShipWarpStatus(makeShip(), origin, dest, [fieldAt({ starId: 2 })], {
      hasDeepWarpBubble: true,
      isProtected: protectedNone,
    });
    expect(status).toEqual({ disrupted: true, deepWarpBubbleActive: false, redirectBlocked: true });
  });

  it('returns no effect when outside all fields, for non-transit ships, or when protected', () => {
    const outside = computeShipWarpStatus(
      makeShip({ transit_progress: 0.2 }),
      origin,
      dest,
      [fieldAt()],
      { hasDeepWarpBubble: false, isProtected: protectedNone }
    );
    expect(outside).toEqual({
      disrupted: false,
      deepWarpBubbleActive: false,
      redirectBlocked: false,
    });

    const atStar = computeShipWarpStatus(
      makeShip({ location_type: 'star', location_id: 9, dest_star_id: null }),
      origin,
      dest,
      [fieldAt()],
      { hasDeepWarpBubble: false, isProtected: protectedNone }
    );
    expect(atStar.disrupted).toBe(false);

    const protectedShip = computeShipWarpStatus(makeShip(), origin, dest, [fieldAt()], {
      hasDeepWarpBubble: false,
      isProtected: () => true,
    });
    expect(protectedShip.disrupted).toBe(false);
  });
});
