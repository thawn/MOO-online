import { parseAttackTargets, serializeAttackTargets } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';

export interface AttackOrdersAgainst {
  shipIds: number[];
  starIds: number[];
  count: number;
}

/** Find player attack orders (ships and deployment stars) targeting an opponent. */
export async function findAttackOrdersAgainst(
  playerId: number,
  opponentId: number
): Promise<AttackOrdersAgainst> {
  const [ships, stars] = await Promise.all([
    ShipsRepo.getByOwner(playerId),
    StarsRepo.getByPlanetOwner(playerId),
  ]);
  const shipIds = ships
    .filter((ship) => parseAttackTargets(ship.attack_targets)?.includes(opponentId))
    .map((ship) => ship.id);
  const starIds = stars
    .filter((star) => parseAttackTargets(star.deployment_attack_targets)?.includes(opponentId))
    .map((star) => star.id);
  return { shipIds, starIds, count: shipIds.length + starIds.length };
}

/**
 * Remove an opponent from all player ship and deployment attack orders.
 * Other target IDs are preserved; explicit empty orders stay explicit.
 * Returns the number of orders updated.
 */
export async function cancelAttacksAgainst(playerId: number, opponentId: number): Promise<number> {
  const [ships, stars] = await Promise.all([
    ShipsRepo.getByOwner(playerId),
    StarsRepo.getByPlanetOwner(playerId),
  ]);
  let updated = 0;

  for (const ship of ships) {
    const parsed = parseAttackTargets(ship.attack_targets);
    if (parsed === null || !parsed.includes(opponentId)) continue;
    const remaining = parsed.filter((id) => id !== opponentId);
    await ShipsRepo.setAttackTargets([ship.id], serializeAttackTargets(remaining) ?? '');
    updated++;
  }

  for (const star of stars) {
    const parsed = parseAttackTargets(star.deployment_attack_targets);
    if (parsed === null || !parsed.includes(opponentId)) continue;
    const remaining = parsed.filter((id) => id !== opponentId);
    await StarsRepo.updateColumn(
      star.id,
      'deployment_attack_targets',
      serializeAttackTargets(remaining) ?? ''
    );
    updated++;
  }

  return updated;
}

/**
 * Clear star-level deployment and attack orders when a player loses their last
 * planet at a star. Prevents stale orders from surviving planet transfers or
 * captures and being missed by ownership-scoped treaty cancellation.
 */
export async function clearStaleStarAttackOrders(
  starId: number,
  previousOwnerId: number
): Promise<void> {
  const planetsAtStar = await PlanetsRepo.getByStarId(starId);
  if (planetsAtStar.some((planet) => planet.owner_id === previousOwnerId)) return;
  await StarsRepo.updateColumn(starId, 'deployment_target_star_id', null);
  await StarsRepo.updateColumn(starId, 'deployment_attack_targets', null);
  await StarsRepo.setPdAttackTargets(starId, previousOwnerId, null);
}
