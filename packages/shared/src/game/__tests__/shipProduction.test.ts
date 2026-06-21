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

  it('holds ship when canComplete returns false and flows points to next', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 60 });
    const { updated, completed, held } = advanceBuildQueue(
      [item1, item2], 130, [], [],
      () => false,
    );
    expect(completed).toHaveLength(0);
    expect(held).toHaveLength(2);
    expect(updated).toHaveLength(2);
    // item1: 0 + 130 = 130 invested, cost 50 -> held, capped at 50, overflow 80 to item2
    // item2: 0 + 80 = 80 invested, cost 60 -> also held, capped at 60, overflow 20
    expect(updated.find(i => i.id === 1)!.production_points_invested).toBe(50);
    expect(updated.find(i => i.id === 2)!.production_points_invested).toBe(60);
  });

  it('completes ship when canComplete allows and holds when blocked', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 60 });
    const { updated, completed, held } = advanceBuildQueue(
      [item1, item2], 130, [], [],
      (item) => item.id === 1,
    );
    expect(completed).toHaveLength(1);
    expect(completed[0].design.id).toBe(1);
    expect(held).toHaveLength(1);
    expect(held[0].itemId).toBe(2);
    // item1 completes, 130 - 50 = 80 spillover to item2
    // item2 gets 80 invested, cost 60 -> held, capped at 60, overflow 20
    expect(updated.find(i => i.id === 2)!.production_points_invested).toBe(60);
  });

  it('held ships accumulate points across turns', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const { completed, held, updated } = advanceBuildQueue(
      [item1], 50, [], [], () => false,
    );
    expect(completed).toHaveLength(0);
    expect(held).toHaveLength(1);
    expect(updated[0].production_points_invested).toBe(50);

    // Next turn: canComplete now returns true — ship completes without needing more PP
    const item1Updated = updated[0];
    const { completed: completed2, held: held2 } = advanceBuildQueue(
      [item1Updated], 10, [], [], () => true,
    );
    expect(completed2).toHaveLength(1);
    expect(held2).toHaveLength(0);
  });

  it('held ship at cost does not consume PP on subsequent turns', () => {
    // First turn: ship reaches cost but is held
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const { updated } = advanceBuildQueue(
      [item1], 50, [], [], () => false,
    );
    expect(updated[0].production_points_invested).toBe(50);

    // Second turn: still blocked — should NOT accumulate PP beyond cost
    const { updated: updated2 } = advanceBuildQueue(
      updated, 40, [], [], () => false,
    );
    expect(updated2[0].production_points_invested).toBe(50);
  });

  it('held ship at cost lets all PP flow to next queue item', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 60 });

    // First turn: item1 reaches cost, held; overflow 80 to item2, item2 held too
    const { updated } = advanceBuildQueue(
      [item1, item2], 130, [], [], () => false,
    );
    expect(updated.find(i => i.id === 1)!.production_points_invested).toBe(50);
    expect(updated.find(i => i.id === 2)!.production_points_invested).toBe(60);

    // Second turn: both at cost, still blocked — all 100 PP should flow past
    // Without a third item to absorb, PP just passes through
    const { updated: updated2 } = advanceBuildQueue(
      updated, 100, [], [], () => false,
    );
    expect(updated2.find(i => i.id === 1)!.production_points_invested).toBe(50);
    expect(updated2.find(i => i.id === 2)!.production_points_invested).toBe(60);
  });

  it('held ship at cost lets PP flow to next item that can complete', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 40 });

    // First turn: item1 held (blocked), item2 can complete
    const { completed, held, updated } = advanceBuildQueue(
      [item1, item2], 90, [], [],
      (item) => item.id !== 1, // item1 blocked, item2 allowed
    );
    expect(completed).toHaveLength(1);
    expect(completed[0].position).toBe(1); // item2 was at position 1
    expect(held).toHaveLength(1);
    expect(held[0].itemId).toBe(1);
    expect(updated.find(i => i.id === 1)!.production_points_invested).toBe(50);
    // 90 - 50(capped) = 40 overflow -> item2 costs 40, completes, 0 overflow
  });

  it('returns empty held array by default', () => {
    const { held } = advanceBuildQueue([], 100, [], []);
    expect(held).toEqual([]);
  });

  it('completes item further down queue when already at cost from credits', () => {
    // Regression: credits_allocated converted to PP in DB before advanceBuildQueue runs.
    // If position 0 consumes all available PP, an item at position 1 with enough PP
    // from credits should still complete (not silently pushed to remaining).
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 100, production_points_invested: 0 });
    // Item 2 was "bought" with credits: production_points_invested already >= total_cost
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 50, production_points_invested: 50 });

    const { updated, completed } = advanceBuildQueue(
      [item1, item2],
      30, // only 30 PP available - all consumed by item1
      [],
      [],
    );

    expect(completed).toHaveLength(1);
    expect(completed[0].position).toBe(1); // item2 was at position 1
    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBe(1);
    expect(updated[0].production_points_invested).toBeCloseTo(30);
  });

  it('completes multiple credit-bought items even when PP is zero', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 100, production_points_invested: 50 });
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 50, production_points_invested: 50 });
    const item3 = makeQueueItem({ id: 3, position: 2, total_cost: 30, production_points_invested: 30 });

    const { updated, completed } = advanceBuildQueue(
      [item1, item2, item3],
      0, // no PP this turn
      [],
      [],
    );

    // item1 only has 50/100 - stay in queue
    // item2 has 50/50 - should complete
    // item3 has 30/30 - should complete
    expect(completed).toHaveLength(2);
    expect(completed.map(c => c.position)).toEqual([1, 2]);
    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBe(1);
    expect(updated[0].production_points_invested).toBe(50);
  });

  it('holds credit-bought item when canComplete blocks and points flow to next', () => {
    // Item 0 at full cost from credits, but blocked (e.g. troop ship with 0 troops)
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50, production_points_invested: 50 });
    // Item 1 needs 20 PP, should complete from overflow of item2
    const item2 = makeQueueItem({ id: 2, position: 1, total_cost: 20, production_points_invested: 0 });

    const { updated, completed, held } = advanceBuildQueue(
      [item1, item2],
      70, // item1 already at cost (blocked, 0 consumed), all 70 flows to item2
      [],
      [],
      (item) => item.id !== 1, // item1 blocked
    );

    expect(completed).toHaveLength(1);
    expect(completed[0].position).toBe(1); // item2 at position 1
    expect(held).toHaveLength(1);
    expect(held[0].itemId).toBe(1); // item1 held at cost
    // item1 at cost, blocked, all 70 flows to item2 -> completes with 20, 50 excess
    expect(updated.find(i => i.id === 1)!.production_points_invested).toBe(50);
  });

  it('skips repeat items — zero cost, no PP consumed, stays in queue', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { updated, completed } = advanceBuildQueue([item1, repeatItem], 70, [], []);

    expect(completed).toHaveLength(1);
    expect(completed[0].design.name).toBe('Scout');
    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBe(99);
    expect(updated[0].is_repeat).toBe(1);
  });

  it('repeat spawns copy of completed design when preceding item finishes', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { repeatSpawns } = advanceBuildQueue([item1, repeatItem], 50, [], []);

    expect(repeatSpawns).toHaveLength(1);
    expect(repeatSpawns[0].design_id).toBe(1);
    expect(repeatSpawns[0].planet_id).toBe(1);
    expect(repeatSpawns[0].position).toBe(0);
    expect(repeatSpawns[0].production_points_invested).toBe(0);
  });

  it('repeat does not spawn when item before it does not complete', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 100 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { repeatSpawns } = advanceBuildQueue([item1, repeatItem], 50, [], []);

    expect(repeatSpawns).toHaveLength(0);
  });

  it('multiple items before repeat — only last completed spawns (multi-spawn)', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 25 });
    const item2 = makeDesign({ id: 2, name: 'Frigate' });
    const item2Queue = makeQueueItem({ id: 2, design: item2, position: 1, total_cost: 25 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 2,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { repeatSpawns, completed } = advanceBuildQueue([item1, item2Queue, repeatItem], 100, [], []);

    // item1 (25) + item2 (25) complete from queue = 50 PP used. Excess 50 flows to repeat.
    // processRepeatSpawns: 50/25 = 2 more Frigates complete, then 0 PP left -> 1 partial spawn at 0.
    expect(completed).toHaveLength(4); // item1 + item2 + 2 inline repeats
    expect(repeatSpawns).toHaveLength(1); // partial spawn at 0 PP
    expect(repeatSpawns[0].design_id).toBe(2);
    expect(repeatSpawns[0].production_points_invested).toBe(0);
  });

  it('repeat item is renumbered to contiguous position after removal of predecessors', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { updated } = advanceBuildQueue([item1, repeatItem], 50, [], []);

    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBe(99);
    expect(updated[0].position).toBe(0);
  });

  it('repeat with trade goods between item and repeat — trade goods skipped', () => {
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
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 2,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { updated, completed, repeatSpawns } = advanceBuildQueue([item1, tradeGoods, repeatItem], 50, [], []);

    // item1 completes, but next item is trade goods (not repeat), so no spawn
    expect(completed).toHaveLength(1);
    expect(repeatSpawns).toHaveLength(0);
    // trade goods and repeat both remain in queue
    expect(updated).toHaveLength(2);
    expect(updated[0].id).toBe(98);
    expect(updated[1].id).toBe(99);
  });

  it('spawn position must be before the repeat marker in updated queue', () => {
    // Queue: ship(cost=50), repeat. After completion, spawn should be at
    // a position lower than the repeat marker's position in result.updated.
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { repeatSpawns, updated } = advanceBuildQueue([item1, repeatItem], 55, [], []);

    // Repeat marker is in updated — find its position
    const repeatInUpdated = updated.find((u) => u.is_repeat);
    expect(repeatInUpdated).toBeDefined();

    // The spawn's position should equal the repeat's position so the server's
    // insert+bump logic places the spawn before the repeat marker.
    expect(repeatSpawns).toHaveLength(1);
    expect(repeatSpawns[0].position).toBeLessThanOrEqual(repeatInUpdated!.position);
  });

  it('spawn position should be before repeat marker when items exist before the ship', () => {
    // Queue: shipA(partial, cost=100, invested=90), repeat(pos=1), shipB(pos=2, cost=50).
    // 15 PP: shipA goes to 105 >= 100, excess 5, nextIsRepeat triggers spawn at 5 PP.
    // Repeat gets renumbered to pos 0 (since shipA completed). ShipB goes to pos 1.
    // Spawn should be at position < repeat's position.
    const itemA = makeQueueItem({ id: 1, position: 0, total_cost: 100, production_points_invested: 90 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };
    const itemB = makeQueueItem({ id: 2, design: makeDesign({ id: 2, name: 'B' }), position: 2, total_cost: 50 });

    const { repeatSpawns, updated } = advanceBuildQueue(
      [itemA, repeatItem, itemB] as any[], 15, [], []
    );

    const repeatInUpdated = updated.find((u) => u.is_repeat);
    expect(repeatInUpdated).toBeDefined();

    expect(repeatSpawns).toHaveLength(1);
    expect(repeatSpawns[0].position).toBeLessThanOrEqual(repeatInUpdated!.position);
    // shipB should be after the repeat
    const shipBInUpdated = updated.find((u) => u.id === 2);
    expect(shipBInUpdated).toBeDefined();
    expect(shipBInUpdated!.position).toBeGreaterThan(repeatInUpdated!.position);
  });

  it('repeat spawns when credit-bought item completes before repeat', () => {
    // Item at full cost from credits, 0 PP available
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50, production_points_invested: 50 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { completed, repeatSpawns } = advanceBuildQueue([item1, repeatItem], 0, [], []);

    expect(completed).toHaveLength(1);
    expect(repeatSpawns).toHaveLength(1);
    expect(repeatSpawns[0].design_id).toBe(1);
    expect(repeatSpawns[0].production_points_invested).toBe(0);
  });

  it('excess PP carries over to repeat spawn (capped at total_cost - 1)', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    // 120 PP applied — item1 (cost 50) completes, 70 excess
    // Inline repeat: 70/50 = 1 more completes (50 PP), remainder 20 -> partial spawn
    const { completed, repeatSpawns } = advanceBuildQueue([item1, repeatItem], 120, [], []);

    expect(completed).toHaveLength(2); // original + 1 inline repeat
    expect(repeatSpawns).toHaveLength(1);
    expect(repeatSpawns[0].design_id).toBe(1);
    expect(repeatSpawns[0].production_points_invested).toBe(20); // 120 - 50*2 = 20
  });

  it('small excess PP fully carried to repeat spawn', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 50 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    // 55 PP — item1 (cost 50) completes, 5 excess, all goes to spawn
    const { completed, repeatSpawns } = advanceBuildQueue([item1, repeatItem], 55, [], []);

    expect(completed).toHaveLength(1);
    expect(repeatSpawns).toHaveLength(1);
    expect(repeatSpawns[0].production_points_invested).toBe(5);
  });

  it('repeat should spawn multiple ships in one turn when PP is sufficient', () => {
    // item1 costs 10, 50 PP available — should complete item1 + 4 more from repeat (5 total), 
    // remaining 0 PP, one partial spawn at 0 PP to persist repeat chain
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 10 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { completed, repeatSpawns } = advanceBuildQueue([item1, repeatItem], 50, [], []);

    // 50 / 10 = 5 completions (original + 4 inline), 1 partial at 0 PP to persist chain
    expect(completed).toHaveLength(5);
    expect(repeatSpawns).toHaveLength(1);
    expect(repeatSpawns[0].production_points_invested).toBe(0);
  });

  it('repeat should spawn multiple ships with partial remainder', () => {
    // item1 costs 10, 43 PP available — should complete item1 + 3 more (4 total),
    // 3 PP remaining goes to spawn
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 10 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { completed, repeatSpawns } = advanceBuildQueue([item1, repeatItem], 43, [], []);

    expect(completed).toHaveLength(4);
    expect(repeatSpawns).toHaveLength(1);
    expect(repeatSpawns[0].production_points_invested).toBe(3);
  });

  it('repeat with already-progressed item should still multi-spawn', () => {
    // item1 has 5/10 PP, 70 PP available. Needs 5 more to complete, then 65 left = 6 more ships (cost 10 each) + 5 remainder
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 10, production_points_invested: 5 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { completed, repeatSpawns } = advanceBuildQueue([item1, repeatItem], 70, [], []);

    // item1 completes (5 needed from 70), 65 left -> 6 full ships, 5 goes to partial spawn
    expect(completed).toHaveLength(7);
    expect(repeatSpawns).toHaveLength(1);
    expect(repeatSpawns[0].production_points_invested).toBe(5);
  });

  it('repeat should not infinite loop when cost is 0 or negative', () => {
    const item1 = makeQueueItem({ id: 1, position: 0, total_cost: 0 });
    const repeatItem = {
      id: 99,
      planet_id: 1,
      design_id: 0,
      production_points_invested: 0,
      position: 1,
      is_trade_goods: 0,
      is_repeat: 1,
      credits_allocated: 0,
    };

    const { completed, repeatSpawns } = advanceBuildQueue([item1, repeatItem], 100, [], []);

    // Zero-cost ship completes immediately, no PP consumed, spawn also zero-cost -> 
    // should only do the original + at most one more to avoid infinite loop
    expect(completed.length).toBeGreaterThanOrEqual(1);
    expect(completed.length).toBeLessThanOrEqual(2);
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

  it('returns infinity for repeat item (no design)', () => {
    const item = makeQueueItem({
      design: undefined,
      design_id: 0,
      is_repeat: 1,
      total_cost: undefined,
    });
    expect(turnsToComplete(item, 50, [], [])).toBe(Infinity);
  });

  it('returns infinity for trade goods item (no design)', () => {
    const item = makeQueueItem({
      design: undefined,
      design_id: 0,
      is_trade_goods: 1,
      total_cost: undefined,
    });
    expect(turnsToComplete(item, 50, [], [])).toBe(Infinity);
  });
});
