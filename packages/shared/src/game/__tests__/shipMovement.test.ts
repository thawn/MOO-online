/**
 * Unit tests for ship movement functions.
 */

import { describe, it, expect } from 'vitest';
import {
  starDistance,
  advanceFTLShip,
  startFTLTransit,
  estimateEtaTurns,
  redirectFTLTransit,
  moveShipToPlanet,
  moveShipToStar,
  computeReachableStars,
} from '../shipMovement.js';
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
    location_type: 'star',
    location_id: 1,
    star_id: 1,
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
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

describe('starDistance', () => {
  it('returns 0 for identical stars', () => {
    const s = makeStar(1, 0.5, 0.5);
    expect(starDistance(s, s)).toBe(0);
  });

  it('returns correct distance', () => {
    const a = makeStar(1, 0, 0);
    const b = makeStar(2, 0.3, 0.4);
    expect(starDistance(a, b)).toBeCloseTo(0.5);
  });
});

describe('startFTLTransit', () => {
  it('transitions ship to transit state', () => {
    const star1 = makeStar(1, 0.1, 0.2);
    const ship = makeShip({ location_type: 'star', location_id: 1 });
    const updated = startFTLTransit(ship, 2, star1);
    expect(updated.location_type).toBe('transit');
    expect(updated.dest_star_id).toBe(2);
    expect(updated.transit_progress).toBe(0);
    expect(updated.location_id).toBe(1); // origin star id preserved
    expect(updated.origin_x).toBeCloseTo(0.1);
    expect(updated.origin_y).toBeCloseTo(0.2);
  });

  it('throws if ship is not at a star', () => {
    const star1 = makeStar(1, 0, 0);
    const ship = makeShip({ location_type: 'transit' });
    expect(() => startFTLTransit(ship, 2, star1)).toThrow();
  });
});

describe('advanceFTLShip', () => {
  it('advances transit_progress each turn', () => {
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 1, 0); // distance = 1.0
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
      dispatched_this_turn: 1,
    });
    const updated = advanceFTLShip(ship, origin, dest, 0.01);
    // progress += ftlSpeed / distance = 0.01 / 1.0 = 0.01
    expect(updated.transit_progress).toBeCloseTo(0.01);
    expect(updated.location_type).toBe('transit');
    expect(updated.dispatched_this_turn).toBe(1);
  });

  it('arrives when progress reaches 1.0', () => {
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 0.01, 0); // very short distance, arrives in 1 turn
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
      dispatched_this_turn: 1,
    });
    const updated = advanceFTLShip(ship, origin, dest, 0.01);
    expect(updated.location_type).toBe('star');
    expect(updated.location_id).toBe(2);
    expect(updated.dest_star_id).toBeNull();
    expect(updated.transit_progress).toBe(0);
    expect(updated.dispatched_this_turn).toBe(0);
  });

  it('calculates correct turns to traverse distance of 0.5', () => {
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 0.5, 0); // distance = 0.5
    let ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
    });
    // ftlSpeed / 0.5 = 0.02 per turn → arrives in ceil(1/0.02) = 50 turns
    let turnsElapsed = 0;
    while (ship.location_type === 'transit' && turnsElapsed < 200) {
      ship = advanceFTLShip(ship, origin, dest, 0.01);
      turnsElapsed++;
    }
    expect(ship.location_type).toBe('star');
    expect(turnsElapsed).toBe(50);
  });
});

describe('advanceFTLShip with slow fields', () => {
  const fieldAtDest = { x: 1, y: 0, radius: 0.025, slowSpeed: 0.0125 };

  it('adds two turns when approaching a defended star inside the field', () => {
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 1, 0);
    const initial = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
    });

    let baseline = initial;
    let baselineTurns = 0;
    while (baseline.location_type === 'transit' && baselineTurns < 100) {
      baseline = advanceFTLShip(baseline, origin, dest, 0.2);
      baselineTurns++;
    }

    let slowed = initial;
    let slowedTurns = 0;
    while (slowed.location_type === 'transit' && slowedTurns < 100) {
      slowed = advanceFTLShip(slowed, origin, dest, 0.2, [fieldAtDest]);
      slowedTurns++;
    }

    expect(baselineTurns).toBe(5);
    expect(slowedTurns).toBe(baselineTurns + 2);
  });

  it('slows flyby paths that cross a field', () => {
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 1, 0);
    let ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
    });
    const field = { x: 0.5, y: 0, radius: 0.025, slowSpeed: 0.0125 };
    for (let i = 0; i < 3; i++) {
      ship = advanceFTLShip(ship, origin, dest, 0.2, [field]);
    }
    expect(ship.transit_progress).toBeLessThan(0.6);
    expect(ship.transit_progress).toBeGreaterThan(0.4);
  });

  it('does not tunnel through a field in one high-speed turn', () => {
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 1, 0);
    const field = { x: 0.5, y: 0, radius: 0.025, slowSpeed: 0.0125 };
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0.47,
    });
    const updated = advanceFTLShip(ship, origin, dest, 0.2, [field]);
    expect(updated.transit_progress).toBeGreaterThan(0.47);
    expect(updated.transit_progress).toBeLessThan(0.5);
  });

  it('does not slow ships already slower than the field speed', () => {
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 1, 0);
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
    });
    const updated = advanceFTLShip(ship, origin, dest, 0.01, [fieldAtDest]);
    expect(updated.transit_progress).toBeCloseTo(0.01);
  });
});

describe('moveShipToPlanet', () => {
  it('moves ship to planet location', () => {
    const ship = makeShip({ location_type: 'star', location_id: 1 });
    const updated = moveShipToPlanet(ship, 5);
    expect(updated.location_type).toBe('planet');
    expect(updated.location_id).toBe(5);
  });
});

describe('moveShipToStar', () => {
  it('moves ship back to star', () => {
    const ship = makeShip({ location_type: 'planet', location_id: 5 });
    const updated = moveShipToStar(ship, 1);
    expect(updated.location_type).toBe('star');
    expect(updated.location_id).toBe(1);
  });
});

describe('estimateEtaTurns', () => {
  it('returns null for non-transit ship', () => {
    const ship = makeShip({ location_type: 'star', location_id: 1 });
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 0.1, 0);
    expect(estimateEtaTurns(ship, origin, dest, 0.01)).toBeNull();
  });

  it('returns null when ftlSpeed is zero', () => {
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
    });
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 0.1, 0);
    expect(estimateEtaTurns(ship, origin, dest, 0)).toBeNull();
  });

  it('returns null when distance is zero', () => {
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
    });
    const origin = makeStar(1, 0.5, 0.5);
    const dest = makeStar(2, 0.5, 0.5);
    expect(estimateEtaTurns(ship, origin, dest, 0.01)).toBeNull();
  });

  it('computes correct eta for full distance of 1.0', () => {
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
    });
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 1, 0); // distance = 1.0
    expect(estimateEtaTurns(ship, origin, dest, 0.01)).toBe(100);
  });

  it('computes correct eta for half remaining progress', () => {
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0.5,
    });
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 1, 0); // distance = 1.0
    expect(estimateEtaTurns(ship, origin, dest, 0.01)).toBe(50);
  });

  it('computes correct eta for near-complete progress', () => {
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0.99,
    });
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 1, 0); // distance = 1.0
    // remaining = 0.01, progressPerTurn = 0.01/1 = 0.01, turns = ~1 (floating point may round up)
    expect(estimateEtaTurns(ship, origin, dest, 0.01)).toBeGreaterThanOrEqual(1);
    expect(estimateEtaTurns(ship, origin, dest, 0.01)).toBeLessThanOrEqual(2);
  });

  it('returns at least 1 turn remaining', () => {
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0.999,
    });
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 1, 0);
    expect(estimateEtaTurns(ship, origin, dest, 0.01)).toBe(1);
  });

  it('uses origin_x/y when set (redirected ship)', () => {
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
      origin_x: 0.5,
      origin_y: 0.5,
    });
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 0.5, 1.0);
    // Distance from origin_x/y (0.5,0.5) to dest (0.5,1.0) = 0.5
    expect(estimateEtaTurns(ship, origin, dest, 0.01)).toBe(50);
  });

  it('handles non-trivial distance', () => {
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
    });
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 0.6, 0.8); // distance = 1.0
    expect(estimateEtaTurns(ship, origin, dest, 0.01)).toBe(100);
  });

  it('ceils fractional turns', () => {
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0,
    });
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 1, 0);
    // 1.0 / 0.03 = 33.33 → ceil to 34
    expect(estimateEtaTurns(ship, origin, dest, 0.03)).toBe(34);
  });

  it('computes eta consistent with advanceFTLShip turns to arrival', () => {
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 0.5, 0);
    let ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0.2,
    });
    const ftlSpeed = 0.01;
    const eta = estimateEtaTurns(ship, origin, dest, ftlSpeed);
    expect(eta).not.toBeNull();
    // Advance eta turns and verify arrival
    for (let i = 0; i < eta!; i++) {
      ship = advanceFTLShip(ship, origin, dest, ftlSpeed);
    }
    expect(ship.location_type).toBe('star');
    expect(ship.location_id).toBe(2);
  });
});

describe('redirectFTLTransit', () => {
  it('sets origin to current interpolated position on redirect', () => {
    // Ship at 40% progress from star1 (0,0) toward star3 (1,0)
    // Current position = (0.4, 0)
    const star1 = makeStar(1, 0, 0);
    const star3 = makeStar(3, 1, 0);
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 3,
      transit_progress: 0.4,
      origin_x: 0,
      origin_y: 0,
    });
    const updated = redirectFTLTransit(ship, star1, star3, 5);
    expect(updated.location_type).toBe('transit');
    expect(updated.dest_star_id).toBe(5);
    expect(updated.transit_progress).toBe(0);
    expect(updated.location_id).toBe(1); // origin star id unchanged (for cancel/range)
    expect(updated.origin_x).toBeCloseTo(0.4); // current x position
    expect(updated.origin_y).toBeCloseTo(0.0); // current y position
  });

  it('redirect from 50% through a diagonal leg stores correct midpoint', () => {
    // star1=(0,0) → star3=(0.4,0.4), progress=0.5 → midpoint=(0.2,0.2)
    const star1 = makeStar(1, 0, 0);
    const star3 = makeStar(3, 0.4, 0.4);
    const ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 3,
      transit_progress: 0.5,
      origin_x: 0,
      origin_y: 0,
    });
    const updated = redirectFTLTransit(ship, star1, star3, 5);
    expect(updated.origin_x).toBeCloseTo(0.2);
    expect(updated.origin_y).toBeCloseTo(0.2);
  });

  it('redirected ship arrives faster than if it restarted from origin star', () => {
    // star1=(0,0), star3=(1,0), star5=(0,0.1)
    // Ship is 90% of way from star1 to star3 → current pos ≈ (0.9, 0)
    // Redirect to star5=(0,0.1). Distance from current pos ≈ sqrt(0.9²+0.1²) ≈ 0.906
    // Distance from star1 to star5 = 0.1
    // Ship should take ~0.906/0.01 = 90.6 → 91 turns from current pos (not 10 from star1)
    const star1 = makeStar(1, 0, 0);
    const star3 = makeStar(3, 1, 0);
    const star5 = makeStar(5, 0, 0.1);
    let ship = makeShip({
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 3,
      transit_progress: 0.9,
      origin_x: 0,
      origin_y: 0,
    });
    ship = redirectFTLTransit(ship, star1, star3, 5);
    expect(ship.origin_x).toBeCloseTo(0.9);
    expect(ship.origin_y).toBeCloseTo(0.0);

    let turnsElapsed = 0;
    while (ship.location_type === 'transit' && turnsElapsed < 500) {
      ship = advanceFTLShip(ship, star1, star5, 0.01);
      turnsElapsed++;
    }
    expect(ship.location_type).toBe('star');
    expect(ship.location_id).toBe(5);
    // Distance from (0.9,0) to (0,0.1) = sqrt(0.81+0.01) ≈ 0.9055
    // turns = ceil(0.9055 / 0.01) = 91
    expect(turnsElapsed).toBe(91);
  });

  it('throws if ship is not in transit', () => {
    const star1 = makeStar(1, 0, 0);
    const star3 = makeStar(3, 1, 0);
    const ship = makeShip({ location_type: 'star', location_id: 1 });
    expect(() => redirectFTLTransit(ship, star1, star3, 5)).toThrow('must be in transit');
  });
});

describe('computeReachableStars', () => {
  it('returns empty set when no owned stars', () => {
    const stars = [makeStar(1, 0.5, 0.5)];
    const result = computeReachableStars(stars, [], 0.1);
    expect(result.size).toBe(0);
  });

  it('returns all stars within range of owned star', () => {
    const stars = [
      makeStar(1, 0.5, 0.5), // owned
      makeStar(2, 0.5, 0.58), // distance 0.08 from star 1 — within 0.1
      makeStar(3, 0.5, 0.8), // distance 0.3 from star 1 — beyond 0.1
      makeStar(4, 0.2, 0.5), // distance 0.3 from star 1 — beyond 0.1
    ];
    const result = computeReachableStars(stars, [1], 0.1);
    expect(result.has(1)).toBe(true); // owned star itself is reachable
    expect(result.has(2)).toBe(true); // within range
    expect(result.has(3)).toBe(false); // beyond range
    expect(result.has(4)).toBe(false); // beyond range
  });

  it('returns all stars as reachable when all within range', () => {
    const stars = [
      makeStar(1, 0.5, 0.5),
      makeStar(2, 0.5, 0.52), // distance 0.02
    ];
    const result = computeReachableStars(stars, [1], 0.1);
    expect(result).toEqual(new Set([1, 2]));
  });

  it('returns no stars reachable when none within range', () => {
    const stars = [
      makeStar(1, 0, 0),
      makeStar(2, 1, 1), // distance ~1.41
    ];
    const result = computeReachableStars(stars, [1], 0.1);
    expect(result).toEqual(new Set([1])); // only self
  });

  it('uses nearest owned star for range check', () => {
    const stars = [
      makeStar(1, 0, 0), // owned
      makeStar(2, 1, 1), // owned (far away)
      makeStar(3, 0.95, 1), // very close to star 2 — within 0.1
      makeStar(4, 0, 0.05), // close to star 1 — within 0.1
      makeStar(5, 0.5, 0.5), // far from both
    ];
    const result = computeReachableStars(stars, [1, 2], 0.1);
    expect(result.has(1)).toBe(true); // owned
    expect(result.has(2)).toBe(true); // owned
    expect(result.has(3)).toBe(true); // near star 2
    expect(result.has(4)).toBe(true); // near star 1
    expect(result.has(5)).toBe(false); // far from both
  });

  it('excludes owned star IDs that do not exist in allStars', () => {
    const stars = [makeStar(2, 0.5, 0.5)];
    // Owned star ID 1 doesn't exist in allStars, so no owned base
    const result = computeReachableStars(stars, [1], 0.1);
    expect(result.size).toBe(0);
  });

  it('returns only owned star itself when no other stars within range', () => {
    const stars = [
      makeStar(1, 0.5, 0.5), // owned
      makeStar(2, 0.6, 0.6), // distance sqrt(0.01 + 0.01) = sqrt(0.02) ≈ 0.141 > 0.1
      makeStar(3, 0.7, 0.7), // distance sqrt(0.04 + 0.04) ≈ 0.283 > 0.1
    ];
    const result = computeReachableStars(stars, [1], 0.1);
    expect(result.has(1)).toBe(true);
    expect(result.has(2)).toBe(false);
    expect(result.has(3)).toBe(false);
  });

  it('excludes specified owned stars from range base set', () => {
    const stars = [
      makeStar(1, 0, 0), // owned, but blockaded — excluded
      makeStar(2, 0.05, 0), // within 0.1 of star 1, only reachable via star 1
      makeStar(3, 0, 0.08), // within 0.1 of star 1
    ];
    const result = computeReachableStars(stars, [1], 0.1, new Set([1]));
    expect(result.size).toBe(0); // star 1 excluded, nothing reachable
  });

  it('still reachable via non-excluded owned star', () => {
    const stars = [
      makeStar(1, 0, 0), // owned, excluded
      makeStar(2, 1, 1), // owned, not excluded
      makeStar(3, 0.95, 1), // within 0.1 of star 2
    ];
    const result = computeReachableStars(stars, [1, 2], 0.1, new Set([1]));
    expect(result.has(1)).toBe(false); // excluded, not reachable from star 2
    expect(result.has(2)).toBe(true); // owned and not excluded
    expect(result.has(3)).toBe(true); // reachable from star 2
  });

  it('empty excluded set behaves identically to no excluded set', () => {
    const stars = [makeStar(1, 0.5, 0.5), makeStar(2, 0.5, 0.58)];
    const result1 = computeReachableStars(stars, [1], 0.1);
    const result2 = computeReachableStars(stars, [1], 0.1, new Set());
    expect(result2).toEqual(result1);
  });

  it('undefined excluded set behaves identically to no excluded set', () => {
    const stars = [makeStar(1, 0.5, 0.5), makeStar(2, 0.5, 0.58)];
    const result1 = computeReachableStars(stars, [1], 0.1);
    const result2 = computeReachableStars(stars, [1], 0.1, undefined);
    expect(result2).toEqual(result1);
  });

  it('excluding non-owned star has no effect', () => {
    const stars = [makeStar(1, 0.5, 0.5), makeStar(2, 0.5, 0.58)];
    const result1 = computeReachableStars(stars, [1], 0.1);
    const result2 = computeReachableStars(stars, [1], 0.1, new Set([2]));
    expect(result2).toEqual(result1);
  });
});
