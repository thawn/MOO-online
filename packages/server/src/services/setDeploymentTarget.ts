import { computeReachableStars } from '@mooo/shared';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

export async function setDeploymentTarget(
  playerId: number,
  starId: number,
  targetStarId?: number | null
): Promise<ServiceResult> {
  const planetsAtStar = await PlanetsRepo.getByStarId(starId);
  const playerPlanet = planetsAtStar.find((p) => p.owner_id === playerId);
  if (!playerPlanet) return fail(403, `Player ${playerId} does not own a planet at star ${starId}`);

  if (targetStarId !== undefined && targetStarId !== null) {
    const allStars = await StarsRepo.getAll();
    const targetStar = allStars.find((s) => s.id === targetStarId);
    if (!targetStar) return fail(404, `Target star ${targetStarId} not found`);
    if (targetStarId === starId) return fail(400, 'Target star must be different from origin star');

    const player = await PlayersRepo.getById(playerId);
    if (!player) return fail(404, `Player ${playerId} not found`);

    const ownedPlanets = await PlanetsRepo.getByOwner(playerId);
    const ownedStarIds = [...new Set(ownedPlanets.map((p) => p.star_id))];

    const reachableStarIds = computeReachableStars(allStars, ownedStarIds, player.max_ship_range);

    if (!reachableStarIds.has(targetStarId)) {
      return fail(400, 'Target star is beyond maximum ship range');
    }
  }

  const affected = await StarsRepo.updateColumn(
    starId,
    'deployment_target_star_id',
    targetStarId ?? null
  );
  if (affected === 0) return fail(500, 'Failed to update deployment target');

  return ok();
}

export async function changeAllDeploymentTargets(
  playerId: number,
  fromStarId: number,
  targetStarId: number
): Promise<ServiceResult> {
  if (targetStarId === fromStarId)
    return fail(400, 'Target star must be different from origin star');

  const allStars = await StarsRepo.getAll();
  const targetStar = allStars.find((s) => s.id === targetStarId);
  if (!targetStar) return fail(404, `Target star ${targetStarId} not found`);

  const player = await PlayersRepo.getById(playerId);
  if (!player) return fail(404, `Player ${playerId} not found`);

  const ownedPlanets = await PlanetsRepo.getByOwner(playerId);
  const ownedStarIds = [...new Set(ownedPlanets.map((p) => p.star_id))];

  const reachableStarIds = computeReachableStars(allStars, ownedStarIds, player.max_ship_range);

  if (!reachableStarIds.has(targetStarId)) {
    return fail(400, 'Target star is beyond maximum ship range');
  }

  const candidates = allStars.filter((s) => s.deployment_target_star_id === fromStarId);

  if (candidates.length === 0) return fail(404, 'No stars deploy to this star');

  let updated = 0;
  for (const star of candidates) {
    const planetsAtStar = await PlanetsRepo.getByStarId(star.id);
    if (!planetsAtStar.find((p) => p.owner_id === playerId)) continue;

    if (star.id === targetStarId) continue;

    const affected = await StarsRepo.updateColumn(
      star.id,
      'deployment_target_star_id',
      targetStarId
    );
    if (affected > 0) updated++;
  }

  if (updated === 0) return fail(500, 'Failed to update deployment targets');

  return ok();
}
