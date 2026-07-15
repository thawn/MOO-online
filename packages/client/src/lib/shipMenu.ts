import type { Ship, ShipMenuEntry, ShipDesign } from '@mooo/shared';
import { buildShipMenuEntriesWithAll, designHasFTL } from '@mooo/shared';
import type { Fleet } from '@mooo/shared';

/** Build ship menu entries and determine if single-move or picker needed. */
export function computeShipMenuEntries(
  ships: Ship[],
  fleets: Fleet[],
  shipDesigns: ShipDesign[],
  canMoveShipFn?: (s: Ship) => boolean
): ShipMenuEntry[] {
  const designsById = new Map(shipDesigns.map((d) => [d.id, d]));
  for (const s of ships) {
    if (s.design && !designsById.has(s.design_id)) {
      designsById.set(s.design_id, s.design);
    }
  }
  const canMoveShip =
    canMoveShipFn ??
    ((s: Ship): boolean => {
      const d = s.design ?? designsById.get(s.design_id);
      return !!d && designHasFTL(d);
    });
  return buildShipMenuEntriesWithAll(ships, fleets, canMoveShip);
}
