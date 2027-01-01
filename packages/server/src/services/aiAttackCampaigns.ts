import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { AiAttackCampaignsRepo } from '../db/repositories/AiAttackCampaignsRepo.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function validateAttackCampaignTargets(
  opponentId: number,
  targets: AttackCampaignTargetInput[]
): Promise<ServiceResult<void>> {
  if (!Array.isArray(targets) || targets.length === 0) {
    return fail(400, 'attackTargets must be a non-empty array');
  }
  const seen = new Set<number>();
  const planets = await PlanetsRepo.getAll();
  const planetsById = new Map(planets.map((planet) => [planet.id, planet]));
  for (const target of targets) {
    if (!Number.isInteger(target.planetId) || target.planetId <= 0) {
      return fail(400, 'attackTargets planetId must be a positive integer');
    }
    if (!Number.isInteger(target.starId) || target.starId <= 0) {
      return fail(400, 'attackTargets starId must be a positive integer');
    }
    if (target.origin !== 'initial' && target.origin !== 'expansion') {
      return fail(400, 'attackTargets origin must be initial or expansion');
    }
    if (!Number.isInteger(target.addedTurn) || target.addedTurn < 0) {
      return fail(400, 'attackTargets addedTurn must be a non-negative integer');
    }
    if (seen.has(target.planetId)) {
      return fail(400, `Duplicate attack target planet ${target.planetId}`);
    }
    seen.add(target.planetId);
    const planet = planetsById.get(target.planetId);
    if (!planet) return fail(400, `Attack target planet ${target.planetId} not found`);
    if (planet.owner_id !== opponentId) {
      return fail(
        400,
        `Attack target planet ${target.planetId} is not owned by player ${opponentId}`
      );
    }
    if (planet.star_id !== target.starId) {
      return fail(
        400,
        `Attack target star ${target.starId} does not match planet ${target.planetId}`
      );
    }
  }
  return ok();
}

export interface AttackCampaignTargetInput {
  planetId: number;
  starId: number;
  origin: 'initial' | 'expansion';
  addedTurn: number;
}

export interface RecordAiAttackCampaignParams {
  proposerId: number;
  opponentId: number;
  currentTurn: number;
  targets: AttackCampaignTargetInput[];
  status: 'pending' | 'active';
}

/**
 * Validate and persist an AI attack campaign created by a war declaration.
 * Campaign targets must be positive, deduplicated, and owned by the opponent.
 */
export async function recordAiAttackCampaign(
  params: RecordAiAttackCampaignParams
): Promise<ServiceResult<{ opponentId: number }>> {
  const { proposerId, opponentId, currentTurn, targets, status } = params;
  if (!Number.isInteger(proposerId) || proposerId <= 0) {
    return fail(400, 'proposerId must be a positive integer');
  }
  if (!Number.isInteger(opponentId) || opponentId <= 0 || opponentId === proposerId) {
    return fail(400, 'opponentId must be a positive integer distinct from proposerId');
  }
  const validation = await validateAttackCampaignTargets(opponentId, targets);
  if (!validation.ok) return validation;

  const existingCampaign = await AiAttackCampaignsRepo.get(proposerId, opponentId);
  await AiAttackCampaignsRepo.upsert({
    playerId: proposerId,
    opponentId,
    targetPlanets: targets.map((target) => ({ ...target })),
    status,
    capturedInitialTargets: 0,
    unwinnableTurns: 0,
    createdTurn: existingCampaign?.createdTurn ?? (status === 'pending' ? currentTurn : 0),
    updatedTurn: status === 'pending' ? currentTurn : (existingCampaign?.updatedTurn ?? 0),
    abandonedTurn: 0,
    abandonReason: '',
  });
  return ok({ opponentId });
}
