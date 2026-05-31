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
 * Returns true if the given player is actively blockading the specified star.
 *
 * A blockade is active when the player has at least one armed ship
 * (attack > 0) at the star that has is_blockading set to true.
 *
 * @param ships          All ships in the game (or at minimum those at this star).
 * @param starId         The star system to check.
 * @param byPlayerId     The player who may be imposing the blockade.
 * @param componentConfigs Ship component config (needed to compute attack).
 */
export function isStarBlockadedBy(
  ships: Ship[],
  starId: number,
  byPlayerId: number,
  componentConfigs: ShipComponent[],
): boolean {
  return ships.some(
    (s) =>
      s.owner_id === byPlayerId &&
      s.location_type === 'star' &&
      s.location_id === starId &&
      s.is_blockading &&
      computeShipAttack(s.design?.components ?? [], componentConfigs) > 0,
  );
}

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
  componentConfigs: ShipComponent[],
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
 */
export function isPlayerBlockadedAtStar(
  ships: Ship[],
  starId: number,
  playerId: number,
  componentConfigs: ShipComponent[],
): boolean {
  const blockaders = getBlockadingPlayerIds(ships, starId, componentConfigs);
  blockaders.delete(playerId);
  return blockaders.size > 0;
}
