/**
 * Shared helpers for breaking treaties and authorizing armed ship deployment.
 */

import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import {
  canBreakTreaty,
  getTreatyBreakingPenalty,
  designHasFTL,
  computeShipAttack,
  parseAttackTargets,
  serializeAttackTargets,
} from '@mooo/shared';
import type { ShipDesign, ShipComponent, TreatyAuthorization } from '@mooo/shared';
import { loadStarPresence } from './starPresence.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

/**
 * Validate and persist the attack-target order for an armed FTL ship that will
 * auto-deploy from `starId`. Returns a 409 conflict with all present/protected
 * owners when no order is configured and opponents are present, or a 400 when
 * explicit targets are invalid.
 */
export async function authorizeShipDeployment(
  playerId: number,
  starId: number,
  design: ShipDesign,
  components: ShipComponent[],
  targetOwnerIds?: number[],
  legacyAuthorization?: TreatyAuthorization
): Promise<ServiceResult<undefined>> {
  if (!designHasFTL(design) || computeShipAttack(design.components, components) <= 0) {
    return ok(undefined);
  }
  const stars = await StarsRepo.getAll();
  const sourceStar = stars.find((s) => s.id === starId);
  const target = sourceStar?.deployment_target_star_id;
  if (target == null || target === starId) return ok(undefined);

  const { presentOwners, protectedOwners } = await loadStarPresence(playerId, target);
  const protectedSet = new Set(protectedOwners);

  let explicitTargets: number[] | undefined = targetOwnerIds;
  if (explicitTargets === undefined && legacyAuthorization?.target_star_id === target) {
    const legacyTargets =
      legacyAuthorization.protected_owner_ids ??
      legacyAuthorization.opponent_ids ??
      legacyAuthorization.present_owner_ids;
    if (Array.isArray(legacyTargets)) explicitTargets = legacyTargets;
  }

  let selected: number[] | null;
  let persistOrder = false;
  if (explicitTargets !== undefined) {
    if (
      !Array.isArray(explicitTargets) ||
      explicitTargets.some((id) => !Number.isInteger(id) || id <= 0)
    ) {
      return fail(400, 'target_owner_ids must be an array of positive player IDs');
    }
    selected = [...new Set(explicitTargets.filter((id) => id !== playerId))].sort((a, b) => a - b);
    for (const id of selected) {
      if (!presentOwners.includes(id)) {
        return fail(400, `Player ${id} is not present at star ${target}`);
      }
    }
    persistOrder = true;
  } else {
    const stored = parseAttackTargets(sourceStar?.deployment_attack_targets);
    if (stored === null) {
      if (presentOwners.length > 0) {
        const protectedNote =
          protectedOwners.length > 0
            ? ` This will break a non-aggression pact with ${protectedOwners.map((id) => `Player ${id}`).join(', ')}.`
            : '';
        return {
          ok: false,
          status: 409,
          message: `Queueing an armed ship for deployment requires choosing attack targets for the destination star.${protectedNote}`,
          treaty_conflict: {
            target_star_id: target,
            present_owner_ids: presentOwners,
            protected_owner_ids: protectedOwners,
          },
        };
      }
      return ok(undefined);
    }
    selected = stored;
  }

  for (const ownerId of selected) {
    if (presentOwners.includes(ownerId) && protectedSet.has(ownerId)) {
      await breakTreatyWithOpponent(playerId, ownerId);
    }
  }

  if (persistOrder) {
    await StarsRepo.updateColumn(
      starId,
      'deployment_attack_targets',
      serializeAttackTargets(selected)
    );
  }

  return ok(undefined);
}

/**
 * Break a treaty with an opponent, applying the standing penalty.
 * Returns the penalty value, or undefined if the treaty doesn't exist
 * or cannot be broken (war).
 */
export async function breakTreatyWithOpponent(
  playerId: number,
  opponentId: number
): Promise<number | undefined> {
  const existingTreaty = await TreatiesRepo.getPlayerTreaty(playerId, opponentId);
  if (!existingTreaty) return undefined;
  if (!canBreakTreaty(existingTreaty.treatyType)) return undefined;

  const penalty = getTreatyBreakingPenalty(existingTreaty.treatyType);

  if (penalty !== 0) {
    await DiplomaticStatesRepo.modifyStanding(playerId, opponentId, penalty);
  }

  await TreatiesRepo.deleteTreaty(playerId, opponentId);
  return penalty;
}
