import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

export async function setDeploymentTarget(
  playerId: number,
  starId: number,
  targetStarId?: number | null,
): Promise<ServiceResult> {
  const planetsAtStar = await PlanetsRepo.getByStarId(starId);
  const playerPlanet = planetsAtStar.find((p) => p.owner_id === playerId);
  if (!playerPlanet) return fail(403, `Player ${playerId} does not own a planet at star ${starId}`);

  if (targetStarId !== undefined && targetStarId !== null) {
    const stars = await StarsRepo.getAll();
    const targetStar = stars.find((s) => s.id === targetStarId);
    if (!targetStar) return fail(404, `Target star ${targetStarId} not found`);
    if (targetStarId === starId) return fail(400, 'Target star must be different from origin star');
  }

  const affected = await StarsRepo.updateColumn(
    starId,
    'deployment_target_star_id',
    targetStarId ?? null,
  );
  if (affected === 0) return fail(500, 'Failed to update deployment target');

  return ok();
}