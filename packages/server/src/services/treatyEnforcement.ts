/**
 * Shared helper for breaking a treaty with an opponent.
 * Used by routes that auto-break a NAG+ treaty when the player
 * issues an explicit hostile action (ignore_treaty = true).
 */

import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import {
  canBreakTreaty,
  getTreatyBreakingPenalty,
  treatyAllowsCombat,
  designHasFTL,
  computeShipAttack,
} from '@mooo/shared';
import type { ShipDesign, ShipComponent, TreatyAuthorization } from '@mooo/shared';

export interface TreatyConflict {
  ok: false;
  status: 409;
  message: string;
  treaty_conflict: TreatyAuthorization;
}

export async function authorizeShipDeployment(
  playerId: number,
  starId: number,
  design: ShipDesign,
  components: ShipComponent[],
  authorization?: TreatyAuthorization
): Promise<TreatyConflict | undefined> {
  if (!designHasFTL(design) || computeShipAttack(design.components, components) <= 0) return;
  const star = (await StarsRepo.getAll()).find((s) => s.id === starId);
  const target = star?.deployment_target_star_id;
  if (target == null || target === starId) return;
  const owners = await protectedOwnersAtStar(playerId, target);
  if (owners.length === 0) return;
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

export async function protectedOwnersAtStar(playerId: number, starId: number): Promise<number[]> {
  const planets = await PlanetsRepo.getByStarId(starId);
  const owners = [
    ...new Set(
      planets.map((p) => p.owner_id).filter((id): id is number => id != null && id !== playerId)
    ),
  ];
  const treaties = await Promise.all(
    owners.map((id) => TreatiesRepo.getPlayerTreaty(playerId, id))
  );
  return owners.filter((_, i) => treaties[i] && !treatyAllowsCombat(treaties[i]!.treatyType));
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
