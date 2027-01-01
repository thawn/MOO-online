/**
 * Ship production: advance build queues based on a planet's ship resource output.
 *
 * Pure function — takes queue items and ship resource production,
 * returns updated items and any newly completed designs.
 */

import type { ShipBuildQueueItem, ShipDesign, ShipHullSize, ShipComponent } from '../types/ship.js';
import { computeShipCost } from '../config/shipComponents.js';
import { SHIP_UPKEEP_CONFIG } from './shipUpkeep.js';

/** Total production cost of a queue item, preferring its stored cost. */
export function computeQueueItemCost(
  item: Pick<ShipBuildQueueItem, 'total_cost'>,
  design: ShipDesign | undefined,
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[]
): number {
  return (
    item.total_cost ??
    (design
      ? computeShipCost(design.hull_size, design.components, hullConfigs, componentConfigs)
      : 0)
  );
}

export interface QueueItemProgress {
  totalPp: number;
  /** PP equivalent of allocated credits, before capping at remaining cost. */
  ppFromCredits: number;
  /** Credits-derived PP actually applied to this item. */
  appliedCreditsPp: number;
  /** Total progress shown in the UI (invested + all credit-derived PP). */
  progressPp: number;
  /** Remaining PP needed to complete the item. */
  remainingPp: number;
  /** Credits required to buy the remaining PP. */
  creditsNeeded: number;
}

/** Uniform queue-item cost/progress calculation shared by server and client. */
export function computeQueueItemProgress(
  item: Pick<ShipBuildQueueItem, 'total_cost' | 'production_points_invested' | 'credits_allocated'>,
  design: ShipDesign | undefined,
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[]
): QueueItemProgress {
  const totalPp = computeQueueItemCost(item, design, hullConfigs, componentConfigs);
  const investedPp = item.production_points_invested ?? 0;
  const ppFromCredits = (item.credits_allocated ?? 0) * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO;
  const appliedCreditsPp = Math.min(ppFromCredits, Math.max(0, totalPp - investedPp));
  const remainingPp = Math.max(0, totalPp - investedPp - ppFromCredits);
  const creditsNeeded =
    remainingPp > 0 ? Math.ceil(remainingPp / SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO) : 0;
  return {
    totalPp,
    ppFromCredits,
    appliedCreditsPp,
    progressPp: investedPp + ppFromCredits,
    remainingPp,
    creditsNeeded,
  };
}

/** Per-item ETA turns for a star's build queue, with trade goods/repeat barriers. */
export function computeStarBuildQueueETA(
  starBuildQueue: ShipBuildQueueItem[],
  shipPp: number,
  designsById: Map<number, ShipDesign>,
  hullSizes: ShipHullSize[],
  shipComponents: ShipComponent[]
): number[] {
  if (starBuildQueue.length === 0) return [];
  const shipQueue = starBuildQueue.filter((item) => !item.is_trade_goods && !item.is_repeat);
  if (shipQueue.length === 0) return starBuildQueue.map(() => Infinity);
  if (!shipPp || shipPp <= 0) return starBuildQueue.map(() => Infinity);

  const shipEtas: number[] = [];
  let turn = 0;
  let pointsLeft = 0;
  for (const item of shipQueue) {
    const design = item.design ?? designsById.get(item.design_id);
    const progress = computeQueueItemProgress(item, design, hullSizes, shipComponents);
    let remaining = progress.remainingPp - pointsLeft;
    if (remaining <= 0) {
      pointsLeft = -remaining;
      shipEtas.push(turn);
    } else {
      const additionalTurns = Math.ceil(remaining / shipPp);
      turn += additionalTurns;
      const usedInFinalTurn = remaining % shipPp || shipPp;
      pointsLeft = shipPp - usedInFinalTurn;
      shipEtas.push(turn);
    }
  }

  const result: number[] = [];
  let shipIdx = 0;
  let blocked = false;
  for (const item of starBuildQueue) {
    if (item.is_trade_goods || item.is_repeat) {
      blocked = true;
      result.push(Infinity);
    } else if (blocked) {
      result.push(Infinity);
    } else {
      result.push(shipEtas[shipIdx] ?? Infinity);
      shipIdx++;
    }
  }
  return result;
}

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
  /** Production points not consumed by this repeat chain, available to later items. */
  remainingPp: number;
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
          pointsLeft = chain.remainingPp;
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
          pointsLeft = chain.remainingPp;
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
    return { inlineCompletions, partialSpawn: spawn, remainingPp };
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
        return { inlineCompletions, partialSpawn: spawn, remainingPp };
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
      return { inlineCompletions, partialSpawn: spawn, remainingPp: 0 };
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
  return { inlineCompletions, partialSpawn: fallback, remainingPp };
}
