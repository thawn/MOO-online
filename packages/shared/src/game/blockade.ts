/**
 * Blockade mechanics.
 *
 * A star system is blockaded by player X if X has at least one armed ship
 * at the star (location_type='star') with is_blockading=true.
 *
 * Effects of a blockade imposed by player X on star S:
 *   - Opponent ships at S cannot start FTL transit out of the system.
 *   - Opponents cannot colonize planets at S.
 *   - Intra-system movement (star ↔ planet within S) is unaffected.
 *
 * A blockade must be manually activated by the blockading player via
 * POST /api/toggle_blockade. It ends automatically when all blockading
 * ships leave or are destroyed.
 *
 * Pure functions — no side effects.
 */

import type { Ship } from '../types/ship.js';
import type { ShipComponent } from '../types/ship.js';
import { computeShipAttack } from '../config/shipComponents.js';

/**
 * Returns the set of player IDs that are currently blockading the given star.
 * A player is blockading if they have ≥1 active blockading armed ship there.
 *
 * @param ships          All ships to consider.
 * @param starId         The star system to check.
 * @param componentConfigs Ship component config.
 */
export function getBlockadingPlayerIds(
  ships: Ship[],
  starId: number,
  componentConfigs: ShipComponent[]
): Set<number> {
  const ids = new Set<number>();
  for (const s of ships) {
    if (
      s.location_type === 'star' &&
      s.location_id === starId &&
      s.is_blockading &&
      computeShipAttack(s.design?.components ?? [], componentConfigs) > 0
    ) {
      ids.add(s.owner_id);
    }
  }
  return ids;
}

/**
 * Returns true if the given player is blockaded at this star by any opponent.
 * That is, at least one other player is actively blockading the star.
 *
 * @param ships          All ships to consider.
 * @param starId         The star system to check.
 * @param playerId       The player to check (the one who might be blockaded).
 * @param componentConfigs Ship component config.
 * @param isOpponent     Optional filter for which other owners count as opponents.
 *                       Defaults to every other player.
 */
export function isPlayerBlockadedAtStar(
  ships: Ship[],
  starId: number,
  playerId: number,
  componentConfigs: ShipComponent[],
  isOpponent: (ownerId: number) => boolean = (ownerId) => ownerId !== playerId
): boolean {
  const blockaders = getBlockadingPlayerIds(ships, starId, componentConfigs);
  blockaders.delete(playerId);
  for (const ownerId of blockaders) {
    if (isOpponent(ownerId)) return true;
  }
  return false;
}
