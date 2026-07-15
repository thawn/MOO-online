/**
 * Ship production: advance build queues based on a planet's ship resource output.
 *
 * Pure function — takes queue items and ship resource production,
 * returns updated items and any newly completed designs.
 */

import type { ShipBuildQueueItem, ShipDesign, ShipHullSize, ShipComponent } from '../types/ship.js';
import { computeShipCost } from '../config/shipComponents.js';

/** A spawn entry created by repeat-chain processing. Negative id marks it
 * as synthetic (not yet persisted). Insert this into `result.updated` and
 * the server will create the DB row. */
export interface RepeatSpawnEntry extends ShipBuildQueueItem {
  id: number; // always negative
  is_repeat: 0;
  is_trade_goods: 0;
}

/** Result of processing one repeat-chain trigger (preceding item before a
 * repeat marker completed). Inline completions are ships that fulfilled
 * entirely out of PP — they never had a DB queue row. `partialSpawn` is
 * the at-most-one partial item that must be re-inserted before the repeat
 * marker so the chain can persist across turns. If pp divides evenly by
 * cost, partialSpawn still exists with 0 PP invested. */
export interface RepeatChainResult {
  inlineCompletions: ShipDesign[];
  partialSpawn: RepeatSpawnEntry;
}

export interface ProductionAdvanceResult {
  /** Queue items still in progress, plus any partial repeat spawn inserted
   * before the repeat marker. Items with negative `id` are synthetic spawns
   * that need DB insertion. All positions are contiguous 0..N-1. */
  updated: ShipBuildQueueItem[];
  /** Designs for ships that have been completed this turn (includes both
   * queue completions and inline repeat completions). */
  completed: { design: ShipDesign; position: number }[];
  /** Designs that reached cost but could not complete (held, points flow forward). */
  held: { itemId: number; design: ShipDesign; position: number }[];
}

/** Whether a queue item is a repeat (permanent loop item). */
function isRepeatItem(item: ShipBuildQueueItem): boolean {
  return (item.is_repeat ?? 0) === 1;
}

/** Whether a queue item is trade goods. */
function isTradeGoodsItem(item: ShipBuildQueueItem): boolean {
  return (item.is_trade_goods ?? 0) === 1;
}

/** Counter for generating unique negative IDs for synthetic spawn items. */
let _syntheticIdCounter = -1;

function nextSyntheticId(): number {
  return --_syntheticIdCounter;
}

/** Reset synthetic ID counter (for deterministic testing). */
export function resetSyntheticIdCounter(): void {
  _syntheticIdCounter = -1;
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
 * The partial repeat spawn is inserted directly into `updated` at the
 * correct position (before the repeat marker) with a negative ID. The
 * server creates the DB row and replaces the negative ID with the new
 * auto-increment ID.
 *
 * @param queue              Current build queue for the planet, sorted by position.
 *                           Must include repeat items. Trade goods may be excluded.
 * @param shipResourceOutput Production points available this turn (from shipResources slider).
 * @param hullConfigs        Hull configs loaded from DB (used to compute total_cost if not set).
 * @param componentConfigs   Component configs loaded from DB (used to compute total_cost if not set).
 * @param canComplete        Optional callback. If it returns false for a item that reached cost,
 *                           the ship is held (points flow to next item). Default allows everything.
 * @returns Updated queue (with any partial repeat spawn already inserted),
 *          completed designs (including inline repeat completions), and held items.
 */
export function advanceBuildQueue(
  queue: ShipBuildQueueItem[],
  shipResourceOutput: number,
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
  canComplete?: (item: ShipBuildQueueItem) => boolean
): ProductionAdvanceResult {
  const checkCanComplete = canComplete ?? (() => true);

  if (queue.length === 0) {
    return { updated: queue, completed: [], held: [] };
  }

  const sorted = [...queue].sort((a, b) => a.position - b.position);
  const completed: { design: ShipDesign; position: number }[] = [];
  const held: { itemId: number; design: ShipDesign; position: number }[] = [];
  /** Items that stay in queue, in order. May include synthetic partial
   * repeat spawns (negative id) inserted before the repeat marker. */
  const remaining: ShipBuildQueueItem[] = [];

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
    const totalCost =
      item.total_cost ??
      computeShipCost(design.hull_size, design.components, hullConfigs, componentConfigs);

    // Check for already-complete items BEFORE the pointsLeft guard so that
    // credit-bought ships further down the queue complete even when position 0
    // consumes all available production points. Also prevents a held ship at
    // cost from draining production points every subsequent turn.
    if (item.production_points_invested >= totalCost) {
      if (
        checkCanComplete({ ...item, production_points_invested: totalCost, total_cost: totalCost })
      ) {
        completed.push({ design, position: item.position });
        if (nextIsRepeat) {
          const chain = processRepeatSpawns(
            design,
            item.planet_id,
            totalCost,
            pointsLeft,
            checkCanComplete
          );
          for (const d of chain.inlineCompletions) {
            completed.push({ design: d, position: item.position });
          }
          // Insert partial spawn, then repeat marker.
          remaining.push(chain.partialSpawn);
          // The repeat marker (sorted[i+1]) will be pushed on next iteration.
        }
      } else {
        held.push({ itemId: item.id, design, position: item.position });
        remaining.push({ ...item, production_points_invested: totalCost, total_cost: totalCost });
      }
      continue;
    }

    if (pointsLeft <= 0) {
      // No PP left to apply — keep item as-is
      remaining.push(item);
      continue;
    }

    const invested = item.production_points_invested + pointsLeft;

    if (invested >= totalCost) {
      const excess = invested - totalCost;
      if (
        checkCanComplete({ ...item, production_points_invested: invested, total_cost: totalCost })
      ) {
        completed.push({ design, position: item.position });
        if (nextIsRepeat) {
          const chain = processRepeatSpawns(
            design,
            item.planet_id,
            totalCost,
            excess,
            checkCanComplete
          );
          for (const d of chain.inlineCompletions) {
            completed.push({ design: d, position: item.position });
          }
          remaining.push(chain.partialSpawn);
          // The repeat marker (sorted[i+1]) will be pushed on next iteration.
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

  return { updated: renumbered, completed, held };
}

/**
 * Process a repeat-chain trigger. The preceding item just completed before a
 * repeat marker. Consume `pp` points by completing as many copies as possible.
 * Always produces exactly one partial spawn (to persist the chain).
 */
function processRepeatSpawns(
  design: ShipDesign,
  planetId: number,
  totalCost: number,
  pp: number,
  checkCanComplete: (item: ShipBuildQueueItem) => boolean
): RepeatChainResult {
  const inlineCompletions: ShipDesign[] = [];
  let remainingPp = pp;

  // Guard against zero-cost designs (design validation should prevent this)
  if (totalCost <= 0) {
    const spawn: RepeatSpawnEntry = {
      id: nextSyntheticId(),
      planet_id: planetId,
      design_id: design.id,
      production_points_invested: 0,
      position: 0,
      is_trade_goods: 0,
      is_repeat: 0,
      credits_allocated: 0,
      design,
      total_cost: 0 as number,
    };
    return { inlineCompletions, partialSpawn: spawn };
  }

  const maxIterations = Math.floor(remainingPp / totalCost) + 2;

  for (let iter = 0; iter < maxIterations; iter++) {
    if (remainingPp >= totalCost) {
      const fakeItem: ShipBuildQueueItem = {
        id: -1,
        planet_id: planetId,
        design_id: design.id,
        production_points_invested: totalCost,
        position: 0,
        is_trade_goods: 0,
        is_repeat: 0,
        credits_allocated: 0,
        design,
        total_cost: totalCost,
      };
      if (!checkCanComplete(fakeItem)) {
        // canComplete blocks — store partial with remaining PP
        const investedPp = Math.min(remainingPp, totalCost - 1);
        remainingPp -= investedPp;
        const spawn: RepeatSpawnEntry = {
          id: nextSyntheticId(),
          planet_id: planetId,
          design_id: design.id,
          production_points_invested: investedPp,
          position: 0,
          is_trade_goods: 0,
          is_repeat: 0,
          credits_allocated: 0,
          design,
          total_cost: totalCost,
        };
        return { inlineCompletions, partialSpawn: spawn };
      }
      inlineCompletions.push(design);
      remainingPp -= totalCost;
    } else {
      // 0 <= remainingPp < totalCost — final partial spawn
      const spawn: RepeatSpawnEntry = {
        id: nextSyntheticId(),
        planet_id: planetId,
        design_id: design.id,
        production_points_invested: remainingPp,
        position: 0,
        is_trade_goods: 0,
        is_repeat: 0,
        credits_allocated: 0,
        design,
        total_cost: totalCost,
      };
      return { inlineCompletions, partialSpawn: spawn };
    }
  }

  // Should not reach here: loop completes at least one iteration producing
  // a partial spawn. Fallback.
  const fallback: RepeatSpawnEntry = {
    id: nextSyntheticId(),
    planet_id: planetId,
    design_id: design.id,
    production_points_invested: 0,
    position: 0,
    is_trade_goods: 0,
    is_repeat: 0,
    credits_allocated: 0,
    design,
    total_cost: totalCost,
  };
  return { inlineCompletions, partialSpawn: fallback };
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
  componentConfigs: ShipComponent[]
): number {
  if (shipResourceOutput <= 0) return Infinity;
  if (!item.design) return Infinity;
  const design = item.design;
  const totalCost =
    item.total_cost ??
    computeShipCost(design.hull_size, design.components, hullConfigs, componentConfigs);
  const remaining = totalCost - item.production_points_invested;
  return Math.ceil(remaining / shipResourceOutput);
}
