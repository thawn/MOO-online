/**
 * Ship repair: restore damaged ships using ship production points.
 *
 * Pure function — takes damaged ships and available production points,
 * returns ships with restored HP and remaining points.
 */

import type { Ship, ShipHullSize, ShipComponent } from '../types/ship.js';
import { computeShipRepairCost } from '../config/shipComponents.js';

/**
 * Apply ship repairs using available production points.
 *
 * Ships are sorted by hp/maxHp ratio ascending (most damaged first). For each
 * ship the full repair cost is computed. If affordable, the ship is fully
 * restored. If not, partial repair is applied proportional to what can be
 * afforded.
 *
 * @param ships            Damaged ships (must have design resolved).
 * @param availablePoints  Production points available for repair.
 * @param hullConfigs      Hull configs loaded from DB.
 * @param componentConfigs Component configs loaded from DB.
 * @returns Updated ships, points consumed, and ships that could not be repaired at all.
 */
export function applyShipRepairs(
  ships: Ship[],
  availablePoints: number,
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
): { repaired: Ship[]; unrepaired: Ship[]; pointsUsed: number } {
  const unrepaired: Ship[] = [];
  const repaired: Ship[] = [];

  if (availablePoints <= 0) {
    return { repaired, unrepaired: ships, pointsUsed: 0 };
  }

  const sorted = [...ships]
    .filter((s) => s.design)
    .sort((a, b) => (a.hp / a.max_hp) - (b.hp / b.max_hp));

  let remaining = availablePoints;

  for (const ship of sorted) {
    const design = ship.design!;
    const cost = computeShipRepairCost(
      ship.hp,
      ship.max_hp,
      design.hull_size,
      design.components,
      hullConfigs,
      componentConfigs,
    );

    if (cost <= 0) {
      unrepaired.push(ship);
      continue;
    }

    if (remaining >= cost) {
      remaining -= cost;
      repaired.push({ ...ship, hp: ship.max_hp });
    } else if (remaining > 0) {
      const healRatio = remaining / cost;
      const healPoints = Math.floor(healRatio * (ship.max_hp - ship.hp));
      remaining = 0;
      if (healPoints > 0) {
        repaired.push({ ...ship, hp: Math.min(ship.max_hp, ship.hp + healPoints) });
      } else {
        unrepaired.push(ship);
      }
    } else {
      unrepaired.push(ship);
    }
  }

  return {
    repaired,
    unrepaired,
    pointsUsed: availablePoints - remaining,
  };
}
