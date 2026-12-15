import { computeReachableStars, getBlockadingPlayerIds } from '@mooo/shared';
import type { Star } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { fail } from './types.js';
import type { ServiceResult } from './types.js';

export interface ReachableStarOptions {
  /** Whether to exclude enemy-blockaded stars from the owned-star base. Default false. */
  excludeBlockadedStars?: boolean;
}

/**
 * Compute reachable star IDs for a player's territory.
 *
 * Fetches the player's max_ship_range, owned stars, and (optionally) excludes
 * stars under enemy blockade.  Reuses the shared computeReachableStars logic.
 *
 * @returns allStars, ownedStarIds, reachableStarIds, and (when excludeBlockadedStars is true) excludedStarIds.
 */
export async function computePlayerReachableStars(
  playerId: number,
  options?: ReachableStarOptions
): Promise<
  ServiceResult<{
    allStars: Star[];
    ownedStarIds: number[];
    reachableStarIds: Set<number>;
    excludedStarIds?: Set<number>;
  }>
> {
  const player = await PlayersRepo.getById(playerId);
  if (!player) return fail(404, `Player ${playerId} not found`);

  const allStars = await StarsRepo.getAll();
  const ownedPlanets = await PlanetsRepo.getByOwner(playerId);
  const ownedStarIds = [...new Set(ownedPlanets.map((p) => p.star_id))];

  const excludeBlockaded = options?.excludeBlockadedStars ?? false;
  let excludedStarIds: Set<number> = new Set();

  if (excludeBlockaded) {
    const componentConfigs = await GameConfigRepo.getShipComponents();
    const allShips = await ShipsRepo.getAll();
    const allDesigns = await ShipDesignsRepo.getAll();
    const designsById = new Map(allDesigns.map((d) => [d.id, d]));
    const enrichedShips = allShips.map((s) => ({
      ...s,
      design: designsById.get(s.design_id),
    }));

    for (const starId of ownedStarIds) {
      const blockaders = getBlockadingPlayerIds(enrichedShips, starId, componentConfigs);
      blockaders.delete(playerId);
      if (blockaders.size > 0) {
        excludedStarIds.add(starId);
      }
    }
  }

  const reachableStarIds = computeReachableStars(
    allStars,
    ownedStarIds,
    player.max_ship_range,
    excludedStarIds
  );

  return {
    ok: true,
    data: { allStars, ownedStarIds, reachableStarIds, excludedStarIds },
  };
}

/**
 * Lightweight wrapper that returns ok/fail for deployment-target validation.
 * Callee must have already verified the target star exists.
 */
export async function validateStarInPlayerRange(
  playerId: number,
  targetStarId: number,
  options?: ReachableStarOptions
): Promise<ServiceResult> {
  const result = await computePlayerReachableStars(playerId, options);
  if (!result.ok) return result;

  if (!result.data.reachableStarIds.has(targetStarId)) {
    return fail(400, 'Target star is beyond maximum ship range');
  }

  return { ok: true, data: undefined };
}
