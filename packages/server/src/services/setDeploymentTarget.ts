import { getPresentOwnersAtStar, serializeAttackTargets } from '@mooo/shared';
import { validateStarInPlayerRange } from './shipRange.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { fail } from './types.js';
import type { ServiceResult } from './types.js';

async function resolveDeploymentOrder(
  playerId: number,
  targetStarId: number,
  targetOwnerIds: number[] | undefined
): Promise<{ ok: true; value: string | null } | { ok: false; status: number; message: string }> {
  if (targetOwnerIds === undefined) return { ok: true, value: null };
  if (
    !Array.isArray(targetOwnerIds) ||
    targetOwnerIds.some((id) => !Number.isInteger(id) || id <= 0)
  ) {
    return {
      ok: false,
      status: 400,
      message: 'target_owner_ids must be an array of positive player IDs',
    };
  }
  const normalized = [...new Set(targetOwnerIds.filter((id) => id !== playerId))].sort(
    (a, b) => a - b
  );
  if (normalized.length > 0) {
    const [planets, ships] = await Promise.all([PlanetsRepo.getAll(), ShipsRepo.getAll()]);
    const presentOwners = getPresentOwnersAtStar(targetStarId, playerId, planets, ships);
    for (const id of normalized) {
      if (!presentOwners.includes(id)) {
        return {
          ok: false,
          status: 400,
          message: `Player ${id} is not present at star ${targetStarId}`,
        };
      }
    }
  }
  return { ok: true, value: serializeAttackTargets(normalized) };
}

export async function setDeploymentTarget(
  playerId: number,
  starId: number,
  targetStarId: number | null | undefined,
  targetOwnerIds?: number[]
): Promise<ServiceResult> {
  const planetsAtStar = await PlanetsRepo.getByStarId(starId);
  const playerPlanet = planetsAtStar.find((p) => p.owner_id === playerId);
  if (!playerPlanet) return fail(403, `Player ${playerId} does not own a planet at star ${starId}`);

  let deploymentOrder: string | null = null;
  if (targetStarId !== undefined && targetStarId !== null) {
    const allStars = await StarsRepo.getAll();
    const targetStar = allStars.find((s) => s.id === targetStarId);
    if (!targetStar) return fail(404, `Target star ${targetStarId} not found`);
    if (targetStarId === starId) return fail(400, 'Target star must be different from origin star');

    const rangeResult = await validateStarInPlayerRange(playerId, targetStarId);
    if (!rangeResult.ok) return rangeResult;

    const orderResult = await resolveDeploymentOrder(playerId, targetStarId, targetOwnerIds);
    if (!orderResult.ok) return fail(orderResult.status, orderResult.message);
    deploymentOrder = orderResult.value;
  }

  const affected = await StarsRepo.updateColumn(
    starId,
    'deployment_target_star_id',
    targetStarId ?? null
  );
  if (affected === 0) return fail(500, 'Failed to update deployment target');
  await StarsRepo.updateColumn(starId, 'deployment_attack_targets', deploymentOrder);

  return { ok: true, data: undefined };
}

export async function changeAllDeploymentTargets(
  playerId: number,
  fromStarId: number,
  targetStarId: number,
  targetOwnerIds?: number[]
): Promise<ServiceResult> {
  if (targetStarId === fromStarId)
    return fail(400, 'Target star must be different from origin star');

  const allStars = await StarsRepo.getAll();
  const targetStar = allStars.find((s) => s.id === targetStarId);
  if (!targetStar) return fail(404, `Target star ${targetStarId} not found`);

  const rangeResult = await validateStarInPlayerRange(playerId, targetStarId);
  if (!rangeResult.ok) return rangeResult;

  const orderResult = await resolveDeploymentOrder(playerId, targetStarId, targetOwnerIds);
  if (!orderResult.ok) return fail(orderResult.status, orderResult.message);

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
    if (affected > 0) {
      await StarsRepo.updateColumn(star.id, 'deployment_attack_targets', orderResult.value);
      updated++;
    }
  }

  if (updated === 0) return fail(500, 'Failed to update deployment targets');

  return { ok: true, data: undefined };
}
