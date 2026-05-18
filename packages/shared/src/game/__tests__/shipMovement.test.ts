/**
 * Unit tests for ship movement functions.
 */

import { describe, it, expect } from 'vitest';
import {
  starDistance,
  advanceFTLShip,
  startFTLTransit,
  redirectFTLTransit,
  moveShipToPlanet,
  moveShipToStar,
  FTL_SPEED,
} from '../shipMovement.js';
import type { Ship } from '../../types/ship.js';
import type { Star } from '../../types/star.js';

function makeStar(id: number, x: number, y: number): Star {
  return { id, name: `Star${id}`, type: 'yellow', x, y };
}

function makeShip(overrides: Partial<Ship> = {}): Ship {
  return {
    id: 1,
    owner_id: 1,
    design_id: 1,
    name: 'Scout',
    location_type: 'star',
    location_id: 1,
    dest_star_id: null,
    transit_progress: 0,
    hp: 10,
    max_hp: 10,
    is_retreating: false,
    dispatched_this_turn: 0,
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
    const ship = makeShip({ location_type: 'star', location_id: 1 });
    const updated = startFTLTransit(ship, 2);
    expect(updated.location_type).toBe('transit');
    expect(updated.dest_star_id).toBe(2);
    expect(updated.transit_progress).toBe(0);
    expect(updated.location_id).toBe(1); // origin preserved
  });

  it('throws if ship is not at a star', () => {
    const ship = makeShip({ location_type: 'transit' });
    expect(() => startFTLTransit(ship, 2)).toThrow();
  });
});

describe('advanceFTLShip', () => {
  it('advances transit_progress each turn', () => {
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 1, 0); // distance = 1.0
    const ship = makeShip({ location_type: 'transit', location_id: 1, dest_star_id: 2, transit_progress: 0 });
    const updated = advanceFTLShip(ship, origin, dest);
    // progress += FTL_SPEED / distance = 0.01 / 1.0 = 0.01
    expect(updated.transit_progress).toBeCloseTo(FTL_SPEED);
    expect(updated.location_type).toBe('transit');
  });

  it('arrives when progress reaches 1.0', () => {
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 0.01, 0); // very short distance, arrives in 1 turn
    const ship = makeShip({ location_type: 'transit', location_id: 1, dest_star_id: 2, transit_progress: 0.99 });
    const updated = advanceFTLShip(ship, origin, dest);
    expect(updated.location_type).toBe('star');
    expect(updated.location_id).toBe(2);
    expect(updated.dest_star_id).toBeNull();
    expect(updated.transit_progress).toBe(0);
  });

  it('calculates correct turns to traverse distance of 0.5', () => {
    const origin = makeStar(1, 0, 0);
    const dest = makeStar(2, 0.5, 0); // distance = 0.5
    let ship = makeShip({ location_type: 'transit', location_id: 1, dest_star_id: 2, transit_progress: 0 });
    // FTL_SPEED / 0.5 = 0.02 per turn → arrives in ceil(1/0.02) = 50 turns
    let turnsElapsed = 0;
    while (ship.location_type === 'transit' && turnsElapsed < 200) {
      ship = advanceFTLShip(ship, origin, dest);
      turnsElapsed++;
    }
    expect(ship.location_type).toBe('star');
    expect(turnsElapsed).toBe(50);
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

describe('redirectFTLTransit', () => {
  it('changes dest_star_id on a ship in transit', () => {
    const ship = makeShip({ location_type: 'transit', location_id: 1, dest_star_id: 3, transit_progress: 0.4 });
    const updated = redirectFTLTransit(ship, 5);
    expect(updated.location_type).toBe('transit');
    expect(updated.dest_star_id).toBe(5);
    expect(updated.transit_progress).toBe(0);
    expect(updated.location_id).toBe(1); // origin preserved
  });

  it('throws if ship is not in transit', () => {
    const ship = makeShip({ location_type: 'star', location_id: 1 });
    expect(() => redirectFTLTransit(ship, 5)).toThrow('must be in transit');
  });
});
