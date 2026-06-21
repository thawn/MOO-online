/**
 * Ship production: advance build queues based on a planet's ship resource output.
 *
 * Pure function — takes queue items and ship resource production,
 * returns updated items and any newly completed designs.
 */

import type { ShipBuildQueueItem, ShipDesign, ShipHullSize, ShipComponent } from '../types/ship.js';
import { computeShipCost } from '../config/shipComponents.js';

export interface ProductionAdvanceResult {
  /** Queue items still in progress (production_points_invested updated) */
  updated: ShipBuildQueueItem[];
  /** Designs for ships that have been completed this turn */
  completed: { design: ShipDesign; position: number }[];
  /** Designs that reached cost but could not complete (held, points flow forward) */
  held: { itemId: number; design: ShipDesign; position: number }[];
  /** Spawned repeat items needing DB insertion. Each entry carries the design_id,
   * planet_id, position (where to insert, right before the repeat marker), and
   * production_points_invested (excess PP from the item that just completed). */
  repeatSpawns: { design_id: number; planet_id: number; position: number; production_points_invested: number }[];
}

/** Whether a queue item is a repeat (permanent loop item). */
function isRepeatItem(item: ShipBuildQueueItem): boolean {
  return (item.is_repeat ?? 0) === 1;
}

/** Whether a queue item is trade goods. */
function isTradeGoodsItem(item: ShipBuildQueueItem): boolean {
  return (item.is_trade_goods ?? 0) === 1;
}

/**
 * Advance all build queue items for one planet by the given ship resource output.
 *
 * Items are processed in ascending `position` order. Each turn, the full
 * `shipResourceOutput` is applied to the first item; when it completes, any
 * remaining output spills to the next item (and so on). Completed items are
 * removed from the queue and returned in `completed`.
 *
 * Repeat items (is_repeat=1) are permanent loop markers. When the item
 * immediately before a repeat completes, a new copy of that completed item
 * is spawned before the repeat. The spawn inherits any excess production
 * points that remained after completing the original, so surplus PP is
 * carried forward rather than lost. Repeat items have zero cost and consume
 * no production points.
 *
 * The caller must NOT filter out repeat items from the queue — they must be
 * present for the spawning logic to detect `nextIsRepeat`. Trade goods may
 * still be filtered out (handled separately by the server).
 *
 * @param queue              Current build queue for the planet, sorted by position.
 *                           Must include repeat items. Trade goods may be excluded.
 * @param shipResourceOutput Production points available this turn (from shipResources slider).
 * @param hullConfigs        Hull configs loaded from DB (used to compute total_cost if not set).
 * @param componentConfigs   Component configs loaded from DB (used to compute total_cost if not set).
 * @param canComplete        Optional callback. If it returns false for a item that reached cost,
 *                           the ship is held (points flow to next item). Default allows everything.
 * @returns Updated queue, completed designs, held items, and repeat-spawned items.
 */
export function advanceBuildQueue(
  queue: ShipBuildQueueItem[],
  shipResourceOutput: number,
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
  canComplete?: (item: ShipBuildQueueItem) => boolean,
): ProductionAdvanceResult {
  const checkCanComplete = canComplete ?? (() => true);

  if (queue.length === 0) {
    return { updated: queue, completed: [], held: [], repeatSpawns: [] };
  }

  const sorted = [...queue].sort((a, b) => a.position - b.position);
  const completed: { design: ShipDesign; position: number }[] = [];
  const repeatSpawns: { design_id: number; planet_id: number; position: number; production_points_invested: number }[] = [];
  const held: { itemId: number; design: ShipDesign; position: number }[] = [];
  const remaining: ShipBuildQueueItem[] = [];
  const completedItemId = new Set<number>();

  let pointsLeft = shipResourceOutput;

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    const nextItem = sorted[i + 1];
    const nextIsRepeat = nextItem != null && isRepeatItem(nextItem);

    // Skip repeat items — zero cost, never complete, never consume PP
    if (isRepeatItem(item)) {
      remaining.push(item);
      continue;
    }

    // Skip trade goods — handled separately by server
    if (isTradeGoodsItem(item)) {
      remaining.push(item);
      continue;
    }

    const design = item.design!;
    const totalCost = item.total_cost ?? computeShipCost(design.hull_size, design.components, hullConfigs, componentConfigs);

    // Check for already-complete items BEFORE the pointsLeft guard so that
    // credit-bought ships further down the queue complete even when position 0
    // consumes all available production points. Also prevents a held ship at
    // cost from draining production points every subsequent turn.
    if (item.production_points_invested >= totalCost) {
      if (checkCanComplete({ ...item, production_points_invested: totalCost, total_cost: totalCost })) {
        completed.push({ design, position: item.position });
        completedItemId.add(item.id);
        if (nextIsRepeat) {
          // Process repeat spawns inline — keep completing ships until PP
          // produces a partial or runs out. Even with 0 PP we spawn one item
          // at 0 invested so the repeat chain persists.
          const beforeCount = completed.length;
          const beforeSpawns = repeatSpawns.length;
          processRepeatSpawns(
            design, item.planet_id, totalCost, remaining.length,
            pointsLeft, completed, repeatSpawns, checkCanComplete,
          );
          const spawnedCompleted = completed.length - beforeCount;
          const partialSpawnPp = repeatSpawns.length > beforeSpawns ? repeatSpawns[repeatSpawns.length - 1].production_points_invested : 0;
          pointsLeft = pointsLeft - spawnedCompleted * totalCost - partialSpawnPp;
        }
      } else {
        held.push({ itemId: item.id, design, position: item.position });
        remaining.push({ ...item, production_points_invested: totalCost, total_cost: totalCost });
      }
      continue;
    }

    const invested = item.production_points_invested + pointsLeft;

    if (invested >= totalCost) {
      const excess = invested - totalCost;
      if (checkCanComplete({ ...item, production_points_invested: invested, total_cost: totalCost })) {
        completed.push({ design, position: item.position });
        completedItemId.add(item.id);
        if (nextIsRepeat) {
          // Process repeat spawns inline — feed excess PP, keep completing
          // ships until the spawn is partial or can't complete further.
          const beforeCount = completed.length;
          const beforeSpawns = repeatSpawns.length;
          processRepeatSpawns(
            design, item.planet_id, totalCost, remaining.length,
            excess, completed, repeatSpawns, checkCanComplete,
          );
          // pointsLeft is whatever processRepeatSpawns left unconsumed
          // (it modifies completed and repeatSpawns in place; remaining
          //  PP after the loop is the excess not used by any spawn).
          // Calculate: total PP consumed by spawned ships = (new completed - beforeCount) * totalCost
          // minus the PP that went into the partial spawn.
          const spawnedCompleted = completed.length - beforeCount;
          const partialSpawnPp = repeatSpawns.length > beforeSpawns ? repeatSpawns[repeatSpawns.length - 1].production_points_invested : 0;
          pointsLeft = excess - spawnedCompleted * totalCost - partialSpawnPp;
        } else {
          pointsLeft = excess;
        }
      } else {
        pointsLeft = excess;
        held.push({ itemId: item.id, design, position: item.position });
        remaining.push({ ...item, production_points_invested: totalCost, total_cost: totalCost });
      }
    } else {
      remaining.push({ ...item, production_points_invested: invested, total_cost: totalCost });
      pointsLeft = 0;
    }
  }

  const renumbered = remaining.map((item, i) => ({ ...item, position: i }));

  return { updated: renumbered, completed, held, repeatSpawns };
}

/**
 * Helper: inline repeat spawn processing. Given a design that completed before
 * a repeat marker, consumes `pp` points by spawning as many copies as possible,
 * completing each fully before spawning the next. Stops when the spawn is
 * partial (pp < totalCost) or canComplete blocks. Appends to `completed` and
 * `repeatSpawns` in place.
 */
function processRepeatSpawns(
  design: ShipDesign,
  planetId: number,
  totalCost: number,
  insertPosition: number,
  pp: number,
  completed: { design: ShipDesign; position: number }[],
  repeatSpawns: { design_id: number; planet_id: number; position: number; production_points_invested: number }[],
  checkCanComplete: (item: ShipBuildQueueItem) => boolean,
): void {
  let remainingPp = pp;

  // Guard against infinite loop for zero-cost designs
  if (totalCost <= 0) {
    // Spawn one item with 0 PP invested (it will complete instantly next turn as a credit item)
    repeatSpawns.push({ design_id: design.id, planet_id: planetId, position: insertPosition, production_points_invested: 0 });
    return;
  }

  // Always spawn at least one item (the repeat chain must persist).
  // If remainingPp === 0, we spawn one partial at 0 PP and stop.
  if (remainingPp === 0) {
    repeatSpawns.push({
      design_id: design.id, planet_id: planetId, position: insertPosition,
      production_points_invested: 0,
    });
    return;
  }

  // Safety cap: at most pp/totalCost + 2 iterations
  const maxIterations = Math.floor(remainingPp / totalCost) + 3;

  for (let iter = 0; iter < maxIterations; iter++) {
    if (remainingPp < 0) break;

    if (remainingPp >= totalCost) {
      // This spawn completes fully
      const fakeItem: ShipBuildQueueItem = {
        id: -1,
        planet_id: planetId,
        design_id: design.id,
        production_points_invested: totalCost,
        position: insertPosition,
        is_trade_goods: 0,
        is_repeat: 0,
        credits_allocated: 0,
        design,
        total_cost: totalCost,
      };
      if (!checkCanComplete(fakeItem)) {
        // canComplete blocks — store partial with remaining PP
        repeatSpawns.push({
          design_id: design.id, planet_id: planetId, position: insertPosition,
          production_points_invested: Math.min(remainingPp, totalCost - 1),
        });
        remainingPp -= repeatSpawns[repeatSpawns.length - 1].production_points_invested;
        break;
      }
      completed.push({ design, position: insertPosition });
      remainingPp -= totalCost;
      // Continue to next iteration — remainingPp is now 0 or positive,
      // the next iteration will either complete another or spawn a partial.
    } else if (remainingPp >= 0) {
      // 0 <= remainingPp < totalCost — spawn as partial (0 or more PP)
      repeatSpawns.push({
        design_id: design.id, planet_id: planetId, position: insertPosition,
        production_points_invested: remainingPp,
      });
      remainingPp = 0;
      break;
    }
  }
}

/**
 * Compute how many turns remain to complete the first item in a build queue.
 *
 * @param item               Build queue item (must have design and total_cost).
 * @param shipResourceOutput Production points per turn.
 * @param hullConfigs        Hull configs loaded from DB.
 * @param componentConfigs   Component configs loaded from DB.
 * @returns Remaining turns, or Infinity when shipResourceOutput is 0.
 */
export function turnsToComplete(
  item: ShipBuildQueueItem,
  shipResourceOutput: number,
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
): number {
  if (shipResourceOutput <= 0) return Infinity;
  if (!item.design) return Infinity;
  const design = item.design;
  const totalCost = item.total_cost ?? computeShipCost(design.hull_size, design.components, hullConfigs, componentConfigs);
  const remaining = totalCost - item.production_points_invested;
  return Math.ceil(remaining / shipResourceOutput);
}
