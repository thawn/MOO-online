import { validateShipDesign } from '@mooo/shared';
import type { TreatyAuthorization } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { authorizeShipDeployment } from './treatyEnforcement.js';
import type { TreatyConflict } from './treatyEnforcement.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

export async function buildShip(
  playerId: number,
  starId: number,
  designId: number,
  authorization?: TreatyAuthorization
): Promise<ServiceResult<{ queue_item_id: number }> | TreatyConflict> {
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

  const conflict = await authorizeShipDeployment(
    playerId,
    starId,
    design,
    componentConfigs,
    authorization
  );
  if (conflict) return conflict;

  const item = await ShipBuildQueueRepo.enqueue(ownedPlanet.id, designId);
  return ok({ queue_item_id: item.id });
}
