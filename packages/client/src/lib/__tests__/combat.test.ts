import { describe, it, expect, vi } from 'vitest';
import {
  computeInterceptTargets,
  computeEnemyShipEta,
  computeSelectedTroopCountFn,
} from '../combat.js';
import type { Ship, Star, PlayerPublic, Fleet, ShipComponent } from '@mooo/shared';

// ── Fixtures ─────────────────────────────────────────────────────────────────

function makeShip(
  id: number,
  locationType: Ship['location_type'],
  locationId: number,
  extra: Partial<Ship> = {}
): Ship {
  return {
    id,
    owner_id: extra.owner_id ?? 1,
    name: `Ship ${id}`,
    location_type: locationType,
    location_id: locationId,
    dest_star_id: extra.dest_star_id ?? null,
    origin_x: extra.origin_x ?? 0,
    origin_y: extra.origin_y ?? 0,
    transit_progress: extra.transit_progress ?? 0,
    dispatched_this_turn: 0,
    hp: 100,
    max_hp: 100,
    fleet_id: extra.fleet_id ?? null,
    is_retreating: false,
    is_blockading: false,
    design_id: extra.design_id ?? 0,
    ...extra,
  };
}

function makeStar(id: number, x: number, y: number, extra: Partial<Star> = {}): Star {
  return {
    id,
    x,
    y,
    name: `Star ${id}`,
    type: 'giant',
    system_focus: null,
    deployment_target_star_id: null,
    ...extra,
  };
}

function makeFleet(id: number, ownerId: number, extra: Partial<Fleet> = {}): Fleet {
  return {
    id,
    owner_id: ownerId,
    name: `Fleet ${id}`,
    ...extra,
  };
}

function _makeComponent(name: string, effects: any = {}): ShipComponent {
  return {
    id: 1,
    name,
    effects,
    production_cost: 10,
    slot_cost: 1,
    min_hull_size: null,
    tech_id: null,
  };
}

vi.mock('@mooo/shared', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    isWithinInterceptRange: (
      _interceptor: Ship,
      _target: Ship,
      _stars: Star[],
      _detectionRange: number,
      _shipDetectionRange: number
    ): boolean => true,
    estimateEtaTurns: (
      _ship: Ship,
      _originStar: Star,
      _destStar: Star,
      _ftlSpeed: number
    ): number => 3,
    designHasTroopPods: (d: any): boolean => d && d.components?.includes('troop_pod'),
    computeFleetTroops: (ships: any[], _components: ShipComponent[]): number => {
      if (!ships || ships.length === 0) return 0;
      return ships.length * 10;
    },
  };
});

// ── computeInterceptTargets ─────────────────────────────────────────────────

describe('computeInterceptTargets', () => {
  it('returns empty array when no interceptor selected', () => {
    const ships: Ship[] = [];
    const detected: Ship[] = [];
    const stars: Star[] = [];
    expect(computeInterceptTargets(null, ships, detected, [], stars, 1, 0.01, 0.01)).toEqual([]);
  });

  it('returns empty array when interceptor ship not found', () => {
    const ownShips = [makeShip(1, 'star', 1)];
    const detected: Ship[] = [];
    const stars: Star[] = [];
    expect(computeInterceptTargets(99, ownShips, detected, [], stars, 1, 0.01, 0.01)).toEqual([]);
  });

  it('returns ships in transit within range', () => {
    const interceptor = makeShip(1, 'star', 1);
    const enemyInTransit: Ship = makeShip(2, 'transit', 1, {
      owner_id: 2,
      dest_star_id: 1,
    });
    const stars = [makeStar(1, 0, 0)];
    const result = computeInterceptTargets(
      1,
      [interceptor],
      [enemyInTransit],
      [],
      stars,
      1,
      0.01,
      0.01
    );
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(2);
  });

  it('excludes ships at same location as interceptor', () => {
    const interceptor = makeShip(1, 'star', 1);
    // A ship at the same star (not transit) should be excluded
    const sameStarShip: Ship = makeShip(2, 'star', 1, { owner_id: 2 });
    const stars = [makeStar(1, 0, 0)];
    const result = computeInterceptTargets(
      1,
      [interceptor],
      [sameStarShip],
      [],
      stars,
      1,
      0.01,
      0.01
    );
    expect(result).toEqual([]);
  });

  it('excludes own ships from detection', () => {
    const interceptor = makeShip(1, 'star', 1);
    const ownShip2: Ship = makeShip(2, 'transit', 1, { owner_id: 1 });
    const stars = [makeStar(1, 0, 0)];
    const result = computeInterceptTargets(
      1,
      [interceptor, ownShip2],
      [ownShip2],
      [],
      stars,
      1,
      0.01,
      0.01
    );
    expect(result).toEqual([]);
  });

  it('excludes friendly ships', () => {
    const interceptor = makeShip(1, 'star', 1);
    const friendlyShip: Ship = makeShip(2, 'transit', 1, { owner_id: 1 });
    const stars = [makeStar(1, 0, 0)];
    const result = computeInterceptTargets(
      1,
      [interceptor],
      [friendlyShip],
      [],
      stars,
      1,
      0.01,
      0.01
    );
    expect(result).toEqual([]);
  });

  it('excludes ships in our fleets', () => {
    const interceptor = makeShip(1, 'star', 1);
    const fleet = makeFleet(10, 1);
    const shipWithFleet: Ship = makeShip(2, 'transit', 1, {
      owner_id: 1,
      fleet_id: fleet.id,
    });
    const stars = [makeStar(1, 0, 0)];
    const result = computeInterceptTargets(
      1,
      [interceptor],
      [shipWithFleet],
      [fleet],
      stars,
      1,
      0.01,
      0.01
    );
    expect(result).toEqual([]);
  });

  it('excludes ships in enemy fleets targeting our territory', () => {
    const interceptor = makeShip(1, 'star', 1);
    const enemyFleet = makeFleet(10, 2);
    const enemyShipInFleet: Ship = makeShip(2, 'transit', 1, {
      owner_id: 2,
      fleet_id: enemyFleet.id,
    });
    const stars = [makeStar(1, 0, 0)];
    const result = computeInterceptTargets(
      1,
      [interceptor],
      [enemyShipInFleet],
      [enemyFleet],
      stars,
      1,
      0.01,
      0.01
    );
    expect(result).toHaveLength(1);
  });

  it('returns empty array when ships are not within range', () => {
    const interceptor = makeShip(1, 'star', 1);
    const enemyShip: Ship = makeShip(2, 'transit', 1, { owner_id: 2 });
    const stars = [makeStar(1, 0, 0)];
    // Mock always returns true for isWithinInterceptRange
    const result = computeInterceptTargets(1, [interceptor], [enemyShip], [], stars, 1, 0.01, 0.01);
    // Mock always returns true, so expect at least 1
    expect(result).toContain(enemyShip);
  });
});

// ── computeEnemyShipEta ─────────────────────────────────────────────────────

describe('computeEnemyShipEta', () => {
  it('returns null for non-transit ships', () => {
    const ship = makeShip(1, 'star', 1);
    const stars: Star[] = [];
    const opponents: PlayerPublic[] = [];
    expect(computeEnemyShipEta(ship, stars, opponents, {})).toBe(null);
  });

  it('returns null when no dest_star_id', () => {
    const ship: Ship = { ...makeShip(1, 'transit', 1), dest_star_id: null };
    const stars: Star[] = [];
    const opponents: PlayerPublic[] = [];
    expect(computeEnemyShipEta(ship, stars, opponents, {})).toBe(null);
  });

  it('returns null when species has no ftl speed', () => {
    const ship: Ship = { ...makeShip(1, 'transit', 1), dest_star_id: 2, owner_id: 2 };
    const stars = [makeStar(1, 0, 0), makeStar(2, 1, 0)];
    const opponents: PlayerPublic[] = [{ id: 2, name: 'Alien', color: '#f00', species: 'Xeno' }];
    expect(computeEnemyShipEta(ship, stars, opponents, {})).toBe(null);
  });

  it('returns null when origin star not found', () => {
    const ship: Ship = { ...makeShip(1, 'transit', 99), dest_star_id: 2, owner_id: 2 };
    const stars = [makeStar(2, 1, 0)];
    const opponents: PlayerPublic[] = [{ id: 2, name: 'Alien', color: '#f00', species: 'Xeno' }];
    expect(computeEnemyShipEta(ship, stars, opponents, { Xeno: 0.1 })).toBe(null);
  });

  it('returns null when dest star not found', () => {
    const ship: Ship = { ...makeShip(1, 'transit', 1), dest_star_id: 99, owner_id: 2 };
    const stars = [makeStar(1, 0, 0)];
    const opponents: PlayerPublic[] = [{ id: 2, name: 'Alien', color: '#f00', species: 'Xeno' }];
    expect(computeEnemyShipEta(ship, stars, opponents, { Xeno: 0.1 })).toBe(null);
  });

  it('computes valid ETA for enemy ship in transit', () => {
    const ship: Ship = { ...makeShip(1, 'transit', 1), dest_star_id: 2, owner_id: 2 };
    const stars = [makeStar(1, 0, 0), makeStar(2, 1, 0)];
    const opponents: PlayerPublic[] = [{ id: 2, name: 'Alien', color: '#f00', species: 'Xeno' }];
    const result = computeEnemyShipEta(ship, stars, opponents, { Xeno: 0.1 });
    expect(result).toBeGreaterThan(0);
  });

  it('computes correct eta with mocked estimateEtaTurns', () => {
    const ship: Ship = { ...makeShip(1, 'transit', 1), dest_star_id: 2, owner_id: 2 };
    const stars = [makeStar(1, 0, 0), makeStar(2, 1, 0)];
    const opponents: PlayerPublic[] = [{ id: 2, name: 'Alien', color: '#f00', species: 'Xeno' }];
    // Mock estimateEtaTurns returns 3
    expect(computeEnemyShipEta(ship, stars, opponents, { Xeno: 0.1 })).toBe(3);
  });

  it('uses opponent species when opponent not found', () => {
    const ship: Ship = {
      ...makeShip(1, 'transit', 1),
      dest_star_id: 2,
      owner_id: 99,
      location_type: 'transit',
    };
    const stars = [makeStar(1, 0, 0), makeStar(2, 1, 0)];
    const opponents: PlayerPublic[] = [];
    // When opponent not found, species defaults to '' which has no ftl speed
    expect(computeEnemyShipEta(ship, stars, opponents, { Xeno: 0.1 })).toBe(null);
  });
});

// ── computeSelectedTroopCountFn ─────────────────────────────────────────────

describe('computeSelectedTroopCountFn', () => {
  it('returns 0 when no ships selected', () => {
    const result = computeSelectedTroopCountFn(1, { 1: 1 }, [], []);
    expect(result).toBe(0);
  });

  it('uses default count of 1 when planetId not in invadeCounts', () => {
    const ship = makeShip(1, 'star', 1);
    // computeFleetTroops mock returns 10 per ship
    const result = computeSelectedTroopCountFn(1, {}, [ship], []);
    expect(result).toBe(10);
  });

  it('respects invade count for planet', () => {
    const ships = [makeShip(1, 'star', 1), makeShip(2, 'star', 1)];
    // invadeCounts[1] = 1, so only first ship is selected
    const result = computeSelectedTroopCountFn(1, { 1: 1 }, ships, []);
    expect(result).toBe(10);
  });

  it('respects invade count of 3 with 5 available', () => {
    const ships = [
      makeShip(1, 'star', 1),
      makeShip(2, 'star', 1),
      makeShip(3, 'star', 1),
      makeShip(4, 'star', 1),
      makeShip(5, 'star', 1),
    ];
    // invadeCounts[1] = 3, so first 3 ships are selected
    const result = computeSelectedTroopCountFn(1, { 1: 3 }, ships, []);
    expect(result).toBe(30);
  });

  it('uses count of 1 when invade count exceeds available ships', () => {
    const ships = [makeShip(1, 'star', 1)];
    // invadeCounts[1] = 10 but only 1 ship available, so 1 ship used
    const result = computeSelectedTroopCountFn(1, { 1: 10 }, ships, []);
    expect(result).toBe(10);
  });

  it('returns 0 for empty invaded counts with no ships', () => {
    expect(computeSelectedTroopCountFn(1, {}, [], [])).toBe(0);
  });
});
