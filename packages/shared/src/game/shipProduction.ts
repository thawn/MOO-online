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
  /** New queue items spawned by repeat items. Each entry has the design_id of the item the repeat cloned. */
  repeatSpawns: { design: ShipDesign; planetId: number; insertPosition: number }[];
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
 * is spawned before the repeat. Repeat items have zero cost and consume
 * no production points.
 *
 * @param queue              Current build queue for the planet, sorted by position.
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
  const repeatSpawns: { design: ShipDesign; planetId: number; insertPosition: number }[] = [];
  const held: { itemId: number; design: ShipDesign; position: number }[] = [];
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
    const totalCost = item.total_cost ?? computeShipCost(design.hull_size, design.components, hullConfigs, componentConfigs);

    // Check for already-complete items BEFORE the pointsLeft guard so that
    // credit-bought ships further down the queue complete even when position 0
    // consumes all available production points. Also prevents a held ship at
    // cost from draining production points every subsequent turn.
    if (item.production_points_invested >= totalCost) {
      if (checkCanComplete({ ...item, production_points_invested: totalCost, total_cost: totalCost })) {
        completed.push({ design, position: item.position });
        if (nextIsRepeat) {
          repeatSpawns.push({ design, planetId: item.planet_id, insertPosition: nextItem.position });
        }
      } else {
        held.push({ itemId: item.id, design, position: item.position });
        remaining.push({ ...item, production_points_invested: totalCost, total_cost: totalCost });
      }
      // pointsLeft unchanged — flows entirely to next item
      continue;
    }

    const invested = item.production_points_invested + pointsLeft;

    if (invested >= totalCost) {
      if (checkCanComplete({ ...item, production_points_invested: invested, total_cost: totalCost })) {
        pointsLeft = invested - totalCost;
        completed.push({ design, position: item.position });
        if (nextIsRepeat) {
          repeatSpawns.push({ design, planetId: item.planet_id, insertPosition: nextItem.position });
        }
      } else {
        pointsLeft = invested - totalCost;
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
