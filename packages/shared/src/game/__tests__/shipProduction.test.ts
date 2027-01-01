/**
 * Unit tests for ship production (build queue advancement).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { advanceBuildQueue } from '../shipProduction.js';
import type { ShipBuildQueueItem, ShipDesign } from '../../types/ship.js';

function makeDesign(overrides: Partial<ShipDesign> = {}): ShipDesign {
  return {
    id: 1,
    name: 'Scout',
    hull_size: 'tiny',
    components: [],
    owner_id: 1,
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
    is_trade_goods: 0,
    is_repeat: 0,
    credits_allocated: 0,
    design,
    total_cost: 50, // Scout: tiny hull base_cost = 50
    ...overrides,
  };
}

function makeRepeatItem(
  overrides: Partial<{ id: number; position: number; planet_id: number }> = {}
): ShipBuildQueueItem {
  return {
    id: 99,
    planet_id: 1,
    design_id: 0,
    production_points_invested: 0,
    position: 1,
    is_trade_goods: 0,
    is_repeat: 1,
    credits_allocated: 0,
    ...overrides,
  };
}

/** Find the synthetic repeat spawn in updated (negative id, not repeat, not trade goods). */
function findSyntheticSpawn(updated: ShipBuildQueueItem[]): ShipBuildQueueItem | undefined {
  return updated.find((u) => u.id < 0 && !u.is_repeat && !u.is_trade_goods);
}

describe('advanceBuildQueue', () => {
  beforeEach(() => {});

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
    expect(updated).toHaveLength(1); // item2 still in progress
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

  it('holds ship when canComplete returns false and flows points to next', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 60 });
    const { updated, completed, held } = advanceBuildQueue(
      [item1, item2],
      130,
      [],
      [],
      () => false
    );
    expect(completed).toHaveLength(0);
    expect(held).toHaveLength(2);
    expect(updated).toHaveLength(2);
    expect(updated.find((i) => i.id === 1)!.production_points_invested).toBe(50);
    expect(updated.find((i) => i.id === 2)!.production_points_invested).toBe(60);
  });

  it('completes ship when canComplete allows and holds when blocked', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 60 });
    const { updated, completed, held } = advanceBuildQueue(
      [item1, item2],
      130,
      [],
      [],
      (item) => item.id === 1
    );
    expect(completed).toHaveLength(1);
    expect(completed[0].design.id).toBe(1);
    expect(held).toHaveLength(1);
    expect(held[0].itemId).toBe(2);
    expect(updated.find((i) => i.id === 2)!.production_points_invested).toBe(60);
  });

  it('held ships accumulate points across turns', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const { completed, held, updated } = advanceBuildQueue([item1], 50, [], [], () => false);
    expect(completed).toHaveLength(0);
    expect(held).toHaveLength(1);
    expect(updated[0].production_points_invested).toBe(50);

    const item1Updated = updated[0];
    const { completed: completed2, held: held2 } = advanceBuildQueue(
      [item1Updated],
      10,
      [],
      [],
      () => true
    );
    expect(completed2).toHaveLength(1);
    expect(held2).toHaveLength(0);
  });

  it('held ship at cost does not consume PP on subsequent turns', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const { updated } = advanceBuildQueue([item1], 50, [], [], () => false);
    expect(updated[0].production_points_invested).toBe(50);

    const { updated: updated2 } = advanceBuildQueue(updated, 40, [], [], () => false);
    expect(updated2[0].production_points_invested).toBe(50);
  });

  it('held ship at cost lets all PP flow to next queue item', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 60 });

    const { updated } = advanceBuildQueue([item1, item2], 130, [], [], () => false);
    expect(updated.find((i) => i.id === 1)!.production_points_invested).toBe(50);
    expect(updated.find((i) => i.id === 2)!.production_points_invested).toBe(60);

    const { updated: updated2 } = advanceBuildQueue(updated, 100, [], [], () => false);
    expect(updated2.find((i) => i.id === 1)!.production_points_invested).toBe(50);
    expect(updated2.find((i) => i.id === 2)!.production_points_invested).toBe(60);
  });

  it('held ship at cost lets PP flow to next item that can complete', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 40 });

    const { completed, held, updated } = advanceBuildQueue(
      [item1, item2],
      90,
      [],
      [],
      (item) => item.id !== 1
    );
    expect(completed).toHaveLength(1);
    expect(completed[0].position).toBe(1);
    expect(held).toHaveLength(1);
    expect(held[0].itemId).toBe(1);
    expect(updated.find((i) => i.id === 1)!.production_points_invested).toBe(50);
  });

  it('returns empty held array by default', () => {
    const { held } = advanceBuildQueue([], 100, [], []);
    expect(held).toEqual([]);
  });

  it('completes item further down queue when already at cost from credits', () => {
    const item1 = makeQueueItem({
      id: 1,
      position: 0,
      total_cost: 100,
      production_points_invested: 0,
    });
    const item2 = makeQueueItem({
      id: 2,
      position: 1,
      total_cost: 50,
      production_points_invested: 50,
    });

    const { updated, completed } = advanceBuildQueue([item1, item2], 30, [], []);

    expect(completed).toHaveLength(1);
    expect(completed[0].position).toBe(1);
    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBe(1);
    expect(updated[0].production_points_invested).toBeCloseTo(30);
  });

  it('completes multiple credit-bought items even when PP is zero', () => {
    const item1 = makeQueueItem({
      id: 1,
      position: 0,
      total_cost: 100,
      production_points_invested: 50,
    });
    const item2 = makeQueueItem({
      id: 2,
      position: 1,
      total_cost: 50,
      production_points_invested: 50,
    });
    const item3 = makeQueueItem({
      id: 3,
      position: 2,
      total_cost: 30,
      production_points_invested: 30,
    });

    const { updated, completed } = advanceBuildQueue([item1, item2, item3], 0, [], []);

    expect(completed).toHaveLength(2);
    expect(completed.map((c) => c.position)).toEqual([1, 2]);
    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBe(1);
    expect(updated[0].production_points_invested).toBe(50);
  });

  it('holds credit-bought item when canComplete blocks and points flow to next', () => {
    const item1 = makeQueueItem({
      id: 1,
      position: 0,
      total_cost: 50,
      production_points_invested: 50,
    });
    const item2 = makeQueueItem({
      id: 2,
      position: 1,
      total_cost: 20,
      production_points_invested: 0,
    });

    const { updated, completed, held } = advanceBuildQueue(
      [item1, item2],
      70,
      [],
      [],
      (item) => item.id !== 1
    );

    expect(completed).toHaveLength(1);
    expect(completed[0].position).toBe(1);
    expect(held).toHaveLength(1);
    expect(held[0].itemId).toBe(1);
    expect(updated.find((i) => i.id === 1)!.production_points_invested).toBe(50);
  });

  it('skips repeat items — zero cost, no PP consumed, stays in queue', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = makeRepeatItem();

    const { updated, completed } = advanceBuildQueue([item1, repeatItem], 70, [], []);

    expect(completed).toHaveLength(1);
    expect(completed[0].design.name).toBe('Scout');
    // Spawn (synthetic, negative id) + repeat marker
    expect(updated).toHaveLength(2);
    const spawn = findSyntheticSpawn(updated);
    expect(spawn).toBeDefined();
    expect(spawn!.position).toBe(0);
    const repeat = updated.find((u) => u.is_repeat)!;
    expect(repeat.position).toBe(1);
  });

  it('repeat spawns a synthetic item before the repeat marker', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = makeRepeatItem();

    const { updated } = advanceBuildQueue([item1, repeatItem], 50, [], []);

    const spawn = findSyntheticSpawn(updated);
    expect(spawn).toBeDefined();
    expect(spawn!.id).toBeLessThan(0);
    expect(spawn!.design_id).toBe(1);
    expect(spawn!.planet_id).toBe(1);
    expect(spawn!.production_points_invested).toBe(0);
    // Spawn is before repeat marker
    const repeat = updated.find((u) => u.is_repeat)!;
    expect(spawn!.position).toBeLessThan(repeat.position);
  });

  it('repeat does not spawn when item before it does not complete', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 100 });
    const repeatItem = makeRepeatItem();

    const { updated } = advanceBuildQueue([item1, repeatItem], 50, [], []);

    expect(findSyntheticSpawn(updated)).toBeUndefined();
  });

  it('multiple items before repeat — only last completed triggers multi-spawn', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 25 });
    const item2 = makeDesign({ id: 2, name: 'Frigate' });
    const item2Queue = makeQueueItem({ id: 2, design: item2, position: 1, total_cost: 25 });
    const repeatItem = makeRepeatItem({ position: 2 });

    const { updated, completed } = advanceBuildQueue([item1, item2Queue, repeatItem], 100, [], []);

    // item1 (25) + item2 (25) complete from queue = 50 PP used. Excess 50 flows to repeat.
    // Inline: 50/25 = 2 more Frigates complete, then 0 PP left -> 1 synthetic spawn at 0.
    expect(completed).toHaveLength(4);
    const spawn = findSyntheticSpawn(updated);
    expect(spawn).toBeDefined();
    expect(spawn!.design_id).toBe(2);
    expect(spawn!.production_points_invested).toBe(0);
  });

  it('repeat item is renumbered to contiguous position after removal of predecessors', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = makeRepeatItem();

    const { updated } = advanceBuildQueue([item1, repeatItem], 50, [], []);

    // Spawn + repeat
    expect(updated).toHaveLength(2);
    const repeat = updated.find((u) => u.is_repeat)!;
    expect(repeat.position).toBe(1);
    // The spawn is at position 0
    const spawn = findSyntheticSpawn(updated)!;
    expect(spawn.position).toBe(0);
  });

  it('repeat with trade goods between item and repeat — trade goods skipped, no spawn', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const tradeGoods = {
      id: 98,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 1,
      is_repeat: 0,
      credits_allocated: 0,
    };
    const repeatItem = makeRepeatItem({ position: 2 });

    const { updated, completed } = advanceBuildQueue([item1, tradeGoods, repeatItem], 50, [], []);

    expect(completed).toHaveLength(1);
    expect(findSyntheticSpawn(updated)).toBeUndefined();
    // trade goods and repeat both remain in queue
    expect(updated).toHaveLength(2);
    expect(updated[0].id).toBe(98);
    expect(updated[1].id).toBe(99);
  });

  it('spawn is inserted before repeat marker in updated array', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = makeRepeatItem();

    const { updated } = advanceBuildQueue([item1, repeatItem], 55, [], []);

    const spawn = findSyntheticSpawn(updated);
    const repeat = updated.find((u) => u.is_repeat);
    expect(spawn).toBeDefined();
    expect(repeat).toBeDefined();
    expect(spawn!.position).toBeLessThan(repeat!.position);
  });

  it('spawn is inserted before repeat marker when items exist after', () => {
    // Queue: shipA(partial, cost=100, invested=90), repeat(pos=1), shipB(pos=2, cost=50).
    // 15 PP: shipA completes, excess 5, nextIsRepeat triggers spawn. Spawn goes
    // before repeat. shipB after repeat.
    const itemA = makeQueueItem({
      id: 1,
      position: 0,
      total_cost: 100,
      production_points_invested: 90,
    });
    const repeatItem = makeRepeatItem({ position: 1 });
    const itemB = makeQueueItem({
      id: 2,
      design: makeDesign({ id: 2, name: 'B' }),
      position: 2,
      total_cost: 50,
    });

    const { updated } = advanceBuildQueue([itemA, repeatItem, itemB] as any[], 15, [], []);

    const spawn = findSyntheticSpawn(updated);
    const repeat = updated.find((u) => u.is_repeat);
    expect(spawn).toBeDefined();
    expect(repeat).toBeDefined();
    expect(spawn!.position).toBeLessThan(repeat!.position);
    const shipB = updated.find((u) => u.id === 2);
    expect(shipB).toBeDefined();
    expect(shipB!.position).toBeGreaterThan(repeat!.position);
  });

  it('does not double-spend PP onto items after a credit-bought repeat chain', () => {
    const itemA = makeQueueItem({
      id: 1,
      position: 0,
      total_cost: 50,
      production_points_invested: 50,
    });
    const repeatItem = makeRepeatItem({ position: 1 });
    const itemB = makeQueueItem({
      id: 2,
      position: 2,
      total_cost: 100,
      production_points_invested: 0,
    });

    const { updated, completed } = advanceBuildQueue([itemA, repeatItem, itemB], 30, [], []);

    expect(completed).toHaveLength(1);
    expect(findSyntheticSpawn(updated)!.production_points_invested).toBe(30);
    expect(updated.find((u) => u.id === 2)!.production_points_invested).toBe(0);
  });

  it('does not double-spend PP onto items after a repeat chain exhausts excess', () => {
    const itemA = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = makeRepeatItem({ position: 1 });
    const itemB = makeQueueItem({
      id: 2,
      position: 2,
      total_cost: 100,
      production_points_invested: 0,
    });

    const { updated, completed } = advanceBuildQueue([itemA, repeatItem, itemB], 130, [], []);

    expect(completed).toHaveLength(2);
    expect(findSyntheticSpawn(updated)!.production_points_invested).toBe(30);
    expect(updated.find((u) => u.id === 2)!.production_points_invested).toBe(0);
  });

  it('passes only unconsumed PP to items after a blocked repeat chain', () => {
    const itemA = makeQueueItem({ id: 1, position: 0, total_cost: 10 });
    const repeatItem = makeRepeatItem({ position: 1 });
    const itemB = makeQueueItem({
      id: 2,
      position: 2,
      total_cost: 100,
      production_points_invested: 0,
    });

    const { updated } = advanceBuildQueue(
      [itemA, repeatItem, itemB],
      30,
      [],
      [],
      (item) => item.id !== -1
    );

    expect(findSyntheticSpawn(updated)!.production_points_invested).toBe(9);
    expect(updated.find((u) => u.id === 2)!.production_points_invested).toBe(11);
  });

  it('repeat spawns when credit-bought item completes before repeat', () => {
    const item1 = makeQueueItem({
      id: 1,
      position: 0,
      total_cost: 50,
      production_points_invested: 50,
    });
    const repeatItem = makeRepeatItem();

    const { updated, completed } = advanceBuildQueue([item1, repeatItem], 0, [], []);

    expect(completed).toHaveLength(1);
    const spawn = findSyntheticSpawn(updated);
    expect(spawn).toBeDefined();
    expect(spawn!.id).toBeLessThan(0);
    expect(spawn!.design_id).toBe(1);
    expect(spawn!.production_points_invested).toBe(0);
  });

  it('excess PP carries over to repeat spawn (capped at total_cost - 1)', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = makeRepeatItem();

    // 120 PP applied — item1 (cost 50) completes, 70 excess
    // Inline: 1 more completes (50 PP), remainder 20 -> partial spawn
    const { updated, completed } = advanceBuildQueue([item1, repeatItem], 120, [], []);

    expect(completed).toHaveLength(2);
    const spawn = findSyntheticSpawn(updated);
    expect(spawn).toBeDefined();
    expect(spawn!.design_id).toBe(1);
    expect(spawn!.production_points_invested).toBe(20);
  });

  it('small excess PP fully carried to repeat spawn', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = makeRepeatItem();

    const { updated, completed } = advanceBuildQueue([item1, repeatItem], 55, [], []);

    expect(completed).toHaveLength(1);
    const spawn = findSyntheticSpawn(updated);
    expect(spawn).toBeDefined();
    expect(spawn!.id).toBeLessThan(0);
    expect(spawn!.production_points_invested).toBe(5);
  });

  it('repeat should spawn multiple ships in one turn when PP is sufficient', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 10 });
    const repeatItem = makeRepeatItem();

    const { updated, completed } = advanceBuildQueue([item1, repeatItem], 50, [], []);

    // 50 / 10 = 5 completions (original + 4 inline), 1 synthetic at 0 PP to persist chain
    expect(completed).toHaveLength(5);
    const spawn = findSyntheticSpawn(updated);
    expect(spawn).toBeDefined();
    expect(spawn!.id).toBeLessThan(0);
    expect(spawn!.production_points_invested).toBe(0);
  });

  it('repeat should spawn multiple ships with partial remainder', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 10 });
    const repeatItem = makeRepeatItem();

    const { updated, completed } = advanceBuildQueue([item1, repeatItem], 43, [], []);

    expect(completed).toHaveLength(4);
    const spawn = findSyntheticSpawn(updated);
    expect(spawn).toBeDefined();
    expect(spawn!.id).toBeLessThan(0);
    expect(spawn!.production_points_invested).toBe(3);
  });

  it('repeat with already-progressed item should still multi-spawn', () => {
    const item1 = makeQueueItem({
      id: 1,
      position: 0,
      total_cost: 10,
      production_points_invested: 5,
    });
    const repeatItem = makeRepeatItem();

    const { updated, completed } = advanceBuildQueue([item1, repeatItem], 70, [], []);

    // item1 completes (5 needed from 70), 65 left -> 6 full ships, 5 goes to partial spawn
    expect(completed).toHaveLength(7);
    const spawn = findSyntheticSpawn(updated);
    expect(spawn).toBeDefined();
    expect(spawn!.id).toBeLessThan(0);
    expect(spawn!.production_points_invested).toBe(5);
  });

  it('repeat should not infinite loop when cost is 0 or negative', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 0 });
    const repeatItem = makeRepeatItem();

    const { updated, completed } = advanceBuildQueue([item1, repeatItem], 100, [], []);

    expect(completed.length).toBeGreaterThanOrEqual(1);
    expect(completed.length).toBeLessThanOrEqual(2);
    const spawn = findSyntheticSpawn(updated);
    expect(spawn).toBeDefined();
    expect(spawn!.id).toBeLessThan(0);
  });

  it('synthetic spawn items have negative IDs', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = makeRepeatItem();

    const { updated } = advanceBuildQueue([item1, repeatItem], 50, [], []);

    const spawn = findSyntheticSpawn(updated);
    expect(spawn).toBeDefined();
    expect(spawn!.id).toBeLessThan(0);
  });

  it('updated array contains only spawn + repeat + remaining items after completions', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 100 });
    const repeatItem = makeRepeatItem({ position: 2 });

    const { updated, completed } = advanceBuildQueue([item1, item2, repeatItem], 50, [], []);

    expect(completed).toHaveLength(1);
    // item1 completed. Spawn + repeat + item2 in queue.
    // But wait: next item after item1 is item2 (not repeat), so no spawn.
    expect(findSyntheticSpawn(updated)).toBeUndefined();
    expect(updated).toHaveLength(2); // item2 + repeat
    expect(updated.find((u) => u.id === 2)).toBeDefined();
    expect(updated.find((u) => u.is_repeat)).toBeDefined();
  });

  it('multiple completions credit + inline', () => {
    // Test that inline completions are detected correctly.
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 20 });
    const repeatItem = makeRepeatItem();

    const { completed } = advanceBuildQueue([item1, repeatItem], 80, [], []);

    // 80 PP, cost 20, item1 completes (20 used), excess 60 -> 3 inline complete (60 used),
    // 0 left -> partial spawn at 0. Total: 4 completions.
    expect(completed).toHaveLength(4);
  });
});
