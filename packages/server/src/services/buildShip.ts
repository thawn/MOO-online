import { validateShipDesign, computeShipAttack, designHasFTL } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { protectedOwnersAtStar, breakTreatyWithOpponent } from './treatyEnforcement.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

export async function buildShip(
  playerId: number,
  starId: number,
  designId: number,
  authorization?: { target_star_id: number; opponent_ids: number[] }
): Promise<
  | ServiceResult<{ queue_item_id: number }>
  | {
      ok: false;
      status: 409;
      message: string;
      treaty_conflict: { target_star_id: number; opponent_ids: number[] };
    }
> {
  const planetsAtStar = await PlanetsRepo.getByStarId(starId);
  const ownedPlanet = planetsAtStar.find((p) => p.owner_id === playerId);
  if (!ownedPlanet) return fail(403, `No owned planet at star ${starId} for player ${playerId}`);

  const design = await ShipDesignsRepo.getById(designId);
  if (!design) return fail(404, `Ship design ${designId} not found`);
  if (design.owner_id !== playerId)
    return fail(403, `Ship design ${designId} is not available to player ${playerId}`);

  const [hullConfigs, componentConfigs] = await Promise.all([
    GameConfigRepo.getHullSizes(),
    GameConfigRepo.getShipComponents(),
  ]);
  const validation = validateShipDesign(
    design.hull_size,
    design.components,
    hullConfigs,
    componentConfigs
  );
  if (!validation.valid) return fail(400, `Invalid ship design: ${validation.errors.join(', ')}`);

  if (designHasFTL(design) && computeShipAttack(design.components, componentConfigs) > 0) {
    const star = (await StarsRepo.getAll()).find((s) => s.id === starId);
    const target = star?.deployment_target_star_id;
    if (target != null && target !== starId) {
      const owners = await protectedOwnersAtStar(playerId, target);
      if (owners.length > 0) {
        if (
          authorization?.target_star_id !== target ||
          !Array.isArray(authorization.opponent_ids) ||
          owners.some((id) => !authorization.opponent_ids.includes(id))
        ) {
          return {
            ok: false,
            status: 409,
            message: `Queueing this armed ship for deployment will break the non-aggression pact with ${owners.map((id) => `Player ${id}`).join(', ')}. Proceed?`,
            treaty_conflict: { target_star_id: target, opponent_ids: owners },
          };
        }
        for (const owner of owners) await breakTreatyWithOpponent(playerId, owner);
      }
    }
  }

  const item = await ShipBuildQueueRepo.enqueue(ownedPlanet.id, designId);
  return ok({ queue_item_id: item.id });
}
