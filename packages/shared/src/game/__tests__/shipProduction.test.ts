/**
 * Unit tests for ship production (build queue advancement).
 */

import { describe, it, expect } from 'vitest';
import { advanceBuildQueue, turnsToComplete } from '../shipProduction.js';
import type { ShipBuildQueueItem, ShipDesign } from '../../types/ship.js';

function makeDesign(overrides: Partial<ShipDesign> = {}): ShipDesign {
  return {
    id: 1,
    name: 'Scout',
    hull_size: 'tiny',
    components: [],
    is_predefined: 1,
    owner_id: null,
    ...overrides,
  };
}

function makeQueueItem(overrides: Partial<ShipBuildQueueItem> = {}): ShipBuildQueueItem {
  const design = overrides.design ?? makeDesign();
  return {
    id: 1,
    planet_id: 1,
    design_id: design.id,
    production_points_invested: 0,
    position: 0,
    design,
    total_cost: 50, // Scout: tiny hull base_cost = 50
    ...overrides,
  };
}

describe('advanceBuildQueue', () => {
  it('returns unchanged queue when output is 0', () => {
    const item = makeQueueItem();
    const { updated, completed } = advanceBuildQueue([item], 0, [], []);
    expect(updated).toHaveLength(1);
    expect(completed).toHaveLength(0);
    expect(updated[0].production_points_invested).toBe(0);
  });

  it('advances production points without completing', () => {
    const item = makeQueueItem({ total_cost: 100 });
    const { updated, completed } = advanceBuildQueue([item], 30, [], []);
    expect(updated).toHaveLength(1);
    expect(completed).toHaveLength(0);
    expect(updated[0].production_points_invested).toBeCloseTo(30);
  });

  it('completes a ship when points reach total_cost', () => {
    const item = makeQueueItem({ total_cost: 50 });
    const { updated, completed } = advanceBuildQueue([item], 50, [], []);
    expect(updated).toHaveLength(0);
    expect(completed).toHaveLength(1);
    expect(completed[0].design.name).toBe('Scout');
  });

  it('completes with excess points and spills to next item', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 100 });
    const { updated, completed } = advanceBuildQueue([item1, item2], 80, [], []);
    expect(completed).toHaveLength(1); // item1 done
    expect(updated).toHaveLength(1);  // item2 still in progress
    // 80 - 50 = 30 points spilled to item2
    expect(updated[0].production_points_invested).toBeCloseTo(30);
  });

  it('completes multiple ships in one turn with enough output', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 50 });
    const { updated, completed } = advanceBuildQueue([item1, item2], 150, [], []);
    expect(completed).toHaveLength(2);
    expect(updated).toHaveLength(0);
  });

  it('returns empty result for empty queue', () => {
    const { updated, completed } = advanceBuildQueue([], 100, [], []);
    expect(updated).toHaveLength(0);
    expect(completed).toHaveLength(0);
  });

  it('re-numbers positions contiguously after completion', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 100 });
    const item3 = makeQueueItem({ id: 3, position: 2, total_cost: 100 });
    const { updated } = advanceBuildQueue([item1, item2, item3], 50, [], []);
    expect(updated.map((i) => i.position)).toEqual([0, 1]);
  });
});

describe('turnsToComplete', () => {
  it('returns infinity when shipResourceOutput is 0', () => {
    const item = makeQueueItem({ total_cost: 100 });
    expect(turnsToComplete(item, 0, [], [])).toBe(Infinity);
  });

  it('calculates correct remaining turns', () => {
    const item = makeQueueItem({ total_cost: 100, production_points_invested: 40 });
    expect(turnsToComplete(item, 30, [], [])).toBe(2); // ceil(60/30) = 2
  });

  it('returns 1 for last turn', () => {
    const item = makeQueueItem({ total_cost: 100, production_points_invested: 90 });
    expect(turnsToComplete(item, 50, [], [])).toBe(1);
  });
});
