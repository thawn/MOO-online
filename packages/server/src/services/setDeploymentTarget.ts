import { validateStarInPlayerRange } from './shipRange.js';
import { treatyAllowsCombat } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { breakTreatyWithOpponent } from './treatyEnforcement.js';
import { fail } from './types.js';
import type { ServiceResult } from './types.js';

export async function setDeploymentTarget(
  playerId: number,
  starId: number,
  targetStarId: number | null | undefined,
  ignoreTreaty?: boolean
): Promise<ServiceResult> {
  const planetsAtStar = await PlanetsRepo.getByStarId(starId);
  const playerPlanet = planetsAtStar.find((p) => p.owner_id === playerId);
  if (!playerPlanet) return fail(403, `Player ${playerId} does not own a planet at star ${starId}`);

  if (targetStarId !== undefined && targetStarId !== null) {
    const allStars = await StarsRepo.getAll();
    const targetStar = allStars.find((s) => s.id === targetStarId);
    if (!targetStar) return fail(404, `Target star ${targetStarId} not found`);
    if (targetStarId === starId) return fail(400, 'Target star must be different from origin star');

    const rangeResult = await validateStarInPlayerRange(playerId, targetStarId);
    if (!rangeResult.ok) return rangeResult;

    // Enforce treaty: check for NAG+ pacts with enemy owners at target star
    {
      const allPlanets = await PlanetsRepo.getAll();
      const enemyOwners = [
        ...new Set(
          allPlanets
            .filter(
              (p) => p.star_id === targetStarId && p.owner_id !== null && p.owner_id !== playerId
            )
            .map((p) => p.owner_id as number)
        ),
      ];
      for (const enemyOwner of enemyOwners) {
        const treaty = await TreatiesRepo.getPlayerTreaty(playerId, enemyOwner);
        if (treaty && !treatyAllowsCombat(treaty.treatyType)) {
          if (!ignoreTreaty) {
            return fail(
              403,
              'Cannot set deployment target while a non-aggression pact is active with a star system owner. ' +
                'Authorize the action to break the pact.'
            );
          }
          await breakTreatyWithOpponent(playerId, enemyOwner);
        }
      }
    }
  }

  const affected = await StarsRepo.updateColumn(
    starId,
    'deployment_target_star_id',
    targetStarId ?? null
  );
  if (affected === 0) return fail(500, 'Failed to update deployment target');

  return { ok: true, data: undefined };
}

export async function changeAllDeploymentTargets(
  playerId: number,
  fromStarId: number,
  targetStarId: number,
  ignoreTreaty?: boolean
): Promise<ServiceResult> {
  if (targetStarId === fromStarId)
    return fail(400, 'Target star must be different from origin star');

  const allStars = await StarsRepo.getAll();
  const targetStar = allStars.find((s) => s.id === targetStarId);
  if (!targetStar) return fail(404, `Target star ${targetStarId} not found`);

  const rangeResult = await validateStarInPlayerRange(playerId, targetStarId);
  if (!rangeResult.ok) return rangeResult;

  // Enforce treaty: check for NAG+ pacts with enemy owners at target star
  {
    const allPlanets = await PlanetsRepo.getAll();
    const enemyOwners = [
      ...new Set(
        allPlanets
          .filter(
            (p) => p.star_id === targetStarId && p.owner_id !== null && p.owner_id !== playerId
          )
          .map((p) => p.owner_id as number)
      ),
    ];
    for (const enemyOwner of enemyOwners) {
      const treaty = await TreatiesRepo.getPlayerTreaty(playerId, enemyOwner);
      if (treaty && !treatyAllowsCombat(treaty.treatyType)) {
        if (!ignoreTreaty) {
          return fail(
            403,
            'Cannot change deployment targets while a non-aggression pact is active with a star system owner. ' +
              'Authorize the action to break the pact.'
          );
        }
        await breakTreatyWithOpponent(playerId, enemyOwner);
      }
    }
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

  return { ok: true, data: undefined };
}
