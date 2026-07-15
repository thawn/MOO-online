import { describe, it, expect } from 'vitest';
import type { Ship } from '@mooo/shared';
import { filterAndSortShips, toggleSort } from '../shipList.js';
import type { ShipSortKey } from '../shipList.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

function design(hullSize = 'medium', components: string[] = []) {
  return { id: 0, name: '', owner_id: 0, hull_size: hullSize, components };
}

function ship(overrides: Partial<Ship> = {}, idx = 0): Ship {
  return {
    id: idx,
    name: `Ship ${idx}`,
    owner_id: 1,
    hp: 100,
    max_hp: 100,
    location_type: 'star' as const,
    location_id: 1,
    design_id: 0,
    is_retreating: false,
    is_blockading: false,
    fleet_id: null,
    dest_star_id: null,
    origin_x: null,
    origin_y: null,
    transit_progress: 0,
    dispatched_this_turn: 0,
    design: design('medium'),
    star_id: null,
    ...overrides,
  };
}

function mockLocation(s: Ship): string {
  if (s.location_type === 'transit') return 'Transit';
  if (s.location_type === 'planet') return `Planet ${s.location_id}`;
  return `Star ${s.location_id}`;
}

function mockUpkeep(_s: Ship): number {
  return 0;
}

// ── filterAndSortShips ──────────────────────────────────────────────────────

describe('filterAndSortShips', () => {
  it('returns empty array when no ships belong to current player', () => {
    const ships = [ship({ owner_id: 2 })];
    const result = filterAndSortShips(ships, 1, 'all', 'name', true, mockLocation, mockUpkeep);
    expect(result).toEqual([]);
  });

  it('returns empty array for empty input', () => {
    expect(filterAndSortShips([], 1, 'all', 'name', true, mockLocation, mockUpkeep)).toEqual([]);
  });

  it('filters by location - star only', () => {
    const ships = [
      ship({ name: 'A', location_type: 'star', location_id: 1 }),
      ship({ name: 'B', location_type: 'planet', location_id: 1 }),
      ship({ name: 'C', location_type: 'transit', location_id: 1 }),
    ];
    const result = filterAndSortShips(ships, 1, 'star', 'name', true, mockLocation, mockUpkeep);
    expect(result.map((s) => s.name)).toEqual(['A']);
  });

  it('filters by location - planet only', () => {
    const ships = [
      ship({ name: 'A', location_type: 'star', location_id: 1 }),
      ship({ name: 'B', location_type: 'planet', location_id: 1 }),
      ship({ name: 'C', location_type: 'transit', location_id: 1 }),
    ];
    const result = filterAndSortShips(ships, 1, 'planet', 'name', true, mockLocation, mockUpkeep);
    expect(result.map((s) => s.name)).toEqual(['B']);
  });

  it('filters by location - transit only', () => {
    const ships = [
      ship({ name: 'A', location_type: 'star', location_id: 1 }),
      ship({ name: 'B', location_type: 'planet', location_id: 1 }),
      ship({ name: 'C', location_type: 'transit', location_id: 1 }),
    ];
    const result = filterAndSortShips(ships, 1, 'transit', 'name', true, mockLocation, mockUpkeep);
    expect(result.map((s) => s.name)).toEqual(['C']);
  });

  it('includes all locations when filter is "all"', () => {
    const ships = [
      ship({ name: 'A', location_type: 'star', location_id: 1 }),
      ship({ name: 'B', location_type: 'planet', location_id: 1 }),
      ship({ name: 'C', location_type: 'transit', location_id: 1 }),
    ];
    const result = filterAndSortShips(ships, 1, 'all', 'name', true, mockLocation, mockUpkeep);
    expect(result.map((s) => s.name)).toEqual(['A', 'B', 'C']);
  });

  it('does not mutate the input array', () => {
    const ships = [ship({ name: 'C' }), ship({ name: 'A' }), ship({ name: 'B' })];
    filterAndSortShips(ships, 1, 'all', 'name', true, mockLocation, mockUpkeep);
    expect(ships.map((s) => s.name)).toEqual(['C', 'A', 'B']);
  });

  describe('sort by name', () => {
    const ships = () => [
      ship({ name: 'Charlie' }),
      ship({ name: 'Alpha' }),
      ship({ name: 'Bravo' }),
    ];

    it('ascending order', () => {
      const result = filterAndSortShips(ships(), 1, 'all', 'name', true, mockLocation, mockUpkeep);
      expect(result.map((s) => s.name)).toEqual(['Alpha', 'Bravo', 'Charlie']);
    });

    it('descending order', () => {
      const result = filterAndSortShips(ships(), 1, 'all', 'name', false, mockLocation, mockUpkeep);
      expect(result.map((s) => s.name)).toEqual(['Charlie', 'Bravo', 'Alpha']);
    });
  });

  describe('sort by design (hull_size)', () => {
    const ships = () => [
      ship({ name: 'A', design: design('large') }),
      ship({ name: 'B', design: design('small') }),
      ship({ name: 'C', design: design('medium') }),
    ];

    it('ascending alphabetical by hull_size', () => {
      // 'large' < 'medium' < 'small' alphabetically
      const result = filterAndSortShips(
        ships(),
        1,
        'all',
        'design',
        true,
        mockLocation,
        mockUpkeep
      );
      expect(result.map((s) => s.name)).toEqual(['A', 'C', 'B']);
    });

    it('descending alphabetical by hull_size', () => {
      const result = filterAndSortShips(
        ships(),
        1,
        'all',
        'design',
        false,
        mockLocation,
        mockUpkeep
      );
      expect(result.map((s) => s.name)).toEqual(['B', 'C', 'A']);
    });

    it('handles ships without design (empty string sorts first)', () => {
      const shipsList = [
        ship({ name: 'A', design: design('medium') }),
        ship({ name: 'B', design: undefined }),
      ];
      const result = filterAndSortShips(
        shipsList,
        1,
        'all',
        'design',
        true,
        mockLocation,
        mockUpkeep
      );
      expect(result[0].name).toBe('B');
      expect(result[1].name).toBe('A');
    });
  });

  describe('sort by hp (percentage)', () => {
    const ships = () => [
      ship({ name: 'A', hp: 50, max_hp: 100 }), // 50%
      ship({ name: 'B', hp: 90, max_hp: 100 }), // 90%
      ship({ name: 'C', hp: 25, max_hp: 100 }), // 25%
    ];

    it('ascending order', () => {
      const result = filterAndSortShips(ships(), 1, 'all', 'hp', true, mockLocation, mockUpkeep);
      expect(result.map((s) => s.name)).toEqual(['C', 'A', 'B']);
    });

    it('descending order', () => {
      const result = filterAndSortShips(ships(), 1, 'all', 'hp', false, mockLocation, mockUpkeep);
      expect(result.map((s) => s.name)).toEqual(['B', 'A', 'C']);
    });

    it('handles zero max_hp as 0%', () => {
      const shipsList = [
        ship({ name: 'A', hp: 50, max_hp: 100 }),
        ship({ name: 'B', hp: 0, max_hp: 0 }),
      ];
      const result = filterAndSortShips(shipsList, 1, 'all', 'hp', true, mockLocation, mockUpkeep);
      expect(result[0].name).toBe('B'); // 0% comes first
      expect(result[1].name).toBe('A'); // 50%
    });
  });

  describe('sort by location', () => {
    const locationMap: Record<string, string> = {
      A: 'Zeta',
      B: 'Alpha',
      C: 'Beta',
    };
    const mockLocFn = (s: Ship) => locationMap[s.name] ?? 'Unknown';

    const ships = () => [ship({ name: 'A' }), ship({ name: 'B' }), ship({ name: 'C' })];

    it('ascending alphabetical by location string', () => {
      const result = filterAndSortShips(ships(), 1, 'all', 'location', true, mockLocFn, mockUpkeep);
      expect(result.map((s) => s.name)).toEqual(['B', 'C', 'A']);
    });

    it('descending alphabetical by location string', () => {
      const result = filterAndSortShips(
        ships(),
        1,
        'all',
        'location',
        false,
        mockLocFn,
        mockUpkeep
      );
      expect(result.map((s) => s.name)).toEqual(['A', 'C', 'B']);
    });
  });

  describe('sort by upkeep', () => {
    const upkeepMap: Record<string, number> = {
      A: 10.5,
      B: 2.3,
      C: 7.8,
    };
    const mockUpFn = (s: Ship) => upkeepMap[s.name] ?? 0;

    const ships = () => [ship({ name: 'A' }), ship({ name: 'B' }), ship({ name: 'C' })];

    it('ascending order', () => {
      const result = filterAndSortShips(ships(), 1, 'all', 'upkeep', true, mockLocation, mockUpFn);
      expect(result.map((s) => s.name)).toEqual(['B', 'C', 'A']);
    });

    it('descending order', () => {
      const result = filterAndSortShips(ships(), 1, 'all', 'upkeep', false, mockLocation, mockUpFn);
      expect(result.map((s) => s.name)).toEqual(['A', 'C', 'B']);
    });
  });

  describe('filter + sort combined', () => {
    it('applies filter before sort', () => {
      const ships = [
        ship({ name: 'Z', location_type: 'star' }),
        ship({ name: 'A', location_type: 'planet' }),
        ship({ name: 'M', location_type: 'star' }),
      ];
      const result = filterAndSortShips(ships, 1, 'star', 'name', true, mockLocation, mockUpkeep);
      expect(result.map((s) => s.name)).toEqual(['M', 'Z']);
    });

    it('returns empty when filter excludes all ships', () => {
      const ships = [ship({ name: 'A', location_type: 'planet' })];
      const result = filterAndSortShips(ships, 1, 'star', 'name', true, mockLocation, mockUpkeep);
      expect(result).toEqual([]);
    });
  });
});

// ── toggleSort ────────────────────────────────────────────────────────────────

describe('toggleSort', () => {
  it('toggles direction when clicking the same column', () => {
    const result = toggleSort('name', true, 'name');
    expect(result).toEqual({ key: 'name', asc: false });
  });

  it('toggles direction back when clicking the same column again', () => {
    const result = toggleSort('name', false, 'name');
    expect(result).toEqual({ key: 'name', asc: true });
  });

  it('resets to ascending when clicking a different column', () => {
    const result = toggleSort('name', false, 'hp');
    expect(result).toEqual({ key: 'hp', asc: true });
  });

  it('keeps ascending when switching from ascending to a different column', () => {
    const result = toggleSort('hp', true, 'location');
    expect(result).toEqual({ key: 'location', asc: true });
  });

  it('works for all column types', () => {
    const keys: ShipSortKey[] = ['name', 'design', 'hp', 'location', 'upkeep'];
    for (const key of keys) {
      const result = toggleSort(key, false, key);
      expect(result).toEqual({ key, asc: true });
    }
  });

  it('three toggles on same key: asc → desc → asc', () => {
    let state = { key: 'name' as ShipSortKey, asc: true };
    state = toggleSort(state.key, state.asc, 'hp'); // switch to hp, asc=true
    state = toggleSort(state.key, state.asc, 'hp'); // same key, asc=false
    state = toggleSort(state.key, state.asc, 'hp'); // same key, asc=true
    expect(state).toEqual({ key: 'hp', asc: true });
  });
});
