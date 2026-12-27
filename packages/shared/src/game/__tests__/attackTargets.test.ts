import { describe, it, expect } from 'vitest';
import {
  aggregateAttackTargets,
  combineAttackTargetOrders,
  getPdAttackTargets,
  getPresentOwnersAtStar,
  parsePdAttackOrders,
  serializePdAttackOrders,
  hasExplicitAttackOrderAgainst,
  parseAttackTargets,
  serializeAttackTargets,
  shouldOwnersEngage,
  resolveLocationCombatDetailed,
} from '../index.js';
import type { Ship, ShipComponent, ShipDesign } from '../../types/index.js';

describe('attack target helpers', () => {
  it('parses null/empty/CSV attack_targets', () => {
    expect(parseAttackTargets(null)).toBeNull();
    expect(parseAttackTargets(undefined)).toBeNull();
    expect(parseAttackTargets('')).toEqual([]);
    expect(parseAttackTargets('3, 2,3')).toEqual([3, 2, 3]);
  });

  it('serializes sorted unique IDs and preserves explicit empty', () => {
    expect(serializeAttackTargets(null)).toBeNull();
    expect(serializeAttackTargets([])).toBe('');
    expect(serializeAttackTargets([3, 2, 3])).toBe('2,3');
  });

  it('aggregates explicit orders; returns null when none exist', () => {
    const ships = [
      { attack_targets: null },
      { attack_targets: '2' },
      { attack_targets: '' },
    ] as Ship[];
    expect(aggregateAttackTargets(ships)).toEqual(new Set([2]));
    expect(aggregateAttackTargets([{ attack_targets: null }] as Ship[])).toBeNull();
  });

  it('detects explicit attack orders against a specific opponent', () => {
    const ships = [
      { attack_targets: null },
      { attack_targets: '3' },
      { attack_targets: '' },
    ] as Ship[];
    expect(hasExplicitAttackOrderAgainst(ships, 2)).toBe(false);
    expect(hasExplicitAttackOrderAgainst(ships, 3)).toBe(true);
    expect(hasExplicitAttackOrderAgainst([{ attack_targets: '2,3' }] as Ship[], 2)).toBe(true);
  });

  it('parses and serializes per-owner planetary defense attack orders', () => {
    const raw = JSON.stringify({ 2: [3, 2, 3], 4: [] });
    expect(parsePdAttackOrders(raw)).toEqual(new Map([[2, [2, 3]]]));
    expect(parsePdAttackOrders('')).toEqual(new Map());
    expect(parsePdAttackOrders('not json')).toEqual(new Map());
    expect(
      serializePdAttackOrders(
        new Map([
          [4, [5, 2]],
          [2, []],
        ])
      )
    ).toBe(JSON.stringify({ 4: [2, 5] }));
    expect(serializePdAttackOrders(new Map())).toBe('');
    expect(getPdAttackTargets(raw, 2)).toEqual([2, 3]);
    expect(getPdAttackTargets(raw, 3)).toBeNull();
  });

  it('combines PD attack targets with ship orders', () => {
    expect(combineAttackTargetOrders(null, null)).toBeNull();
    expect(combineAttackTargetOrders(new Set([2]), null)).toEqual(new Set([2]));
    expect(combineAttackTargetOrders(null, [3])).toEqual(new Set([3]));
    expect(combineAttackTargetOrders(new Set([2]), [3])).toEqual(new Set([2, 3]));
    expect(combineAttackTargetOrders(new Set(), [3])).toEqual(new Set([3]));
  });

  it('engages everyone when neither side has an explicit order', () => {
    expect(shouldOwnersEngage(1, 2, null, null)).toBe(true);
  });

  it('spares owners excluded from an explicit order', () => {
    expect(shouldOwnersEngage(1, 2, new Set([3]), null)).toBe(false);
    expect(shouldOwnersEngage(2, 1, null, new Set([3]))).toBe(false);
    expect(shouldOwnersEngage(1, 3, new Set([3]), null)).toBe(true);
    expect(shouldOwnersEngage(1, 2, new Set([3]), new Set([1]))).toBe(true);
  });

  it('computes present owners from planets and non-transit ships in the system', () => {
    const planets = [
      { id: 10, star_id: 1, owner_id: 2 },
      { id: 11, star_id: 1, owner_id: null },
      { id: 20, star_id: 2, owner_id: 4 },
    ];
    const ships = [
      { owner_id: 1, location_type: 'star', location_id: 1 },
      { owner_id: 3, location_type: 'star', location_id: 1 },
      { owner_id: 5, location_type: 'planet', location_id: 11 },
      { owner_id: 6, location_type: 'planet', location_id: 20 },
      { owner_id: 7, location_type: 'transit', location_id: 1 },
    ];
    expect(getPresentOwnersAtStar(1, 1, planets, ships)).toEqual([2, 3, 5]);
    expect(getPresentOwnersAtStar(2, 1, planets, ships)).toEqual([4, 6]);
    expect(getPresentOwnersAtStar(99, 1, planets, ships)).toEqual([]);
  });
});

describe('resolveLocationCombatDetailed canFight predicate', () => {
  const componentConfigs = [
    { name: 'weapon_laser', effects: { attack: 10 } } as unknown as ShipComponent,
  ];

  function ship(id: number, ownerId: number): Ship {
    return {
      id,
      owner_id: ownerId,
      design_id: 1,
      name: `Ship ${id}`,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 50,
      max_hp: 50,
      is_retreating: false,
      is_stand_down: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      design: {
        id: 1,
        name: 'Warship',
        hull_size: 'small',
        components: ['weapon_laser'],
        owner_id: ownerId,
      } as ShipDesign,
    };
  }

  it('skips pairs rejected by canFight and fights allowed pairs', () => {
    const ships = [ship(1, 1), ship(2, 2), ship(3, 3)];
    const { battles } = resolveLocationCombatDetailed(
      ships,
      componentConfigs,
      'Test',
      1,
      {},
      {},
      () => 0.5,
      [],
      (a, b) => !(a === 1 && b === 2) && !(a === 2 && b === 1)
    );
    const pairs = battles.map((b) => [b.attackerOwnerId, b.defenderOwnerId]);
    expect(pairs).not.toContainEqual([1, 2]);
    expect(pairs).not.toContainEqual([2, 1]);
    expect(pairs).toContainEqual([1, 3]);
  });
});
