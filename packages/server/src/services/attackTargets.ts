import { serializeAttackTargets, treatyAllowsCombat } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { breakTreatyWithOpponent } from './treatyEnforcement.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function setAttackTargets(
  playerId: number,
  starId: number,
  opponentIds: number[]
): Promise<ServiceResult<{ ships_updated: number }>> {
  if (!Array.isArray(opponentIds) || opponentIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    return fail(400, 'opponent_ids must be an array of positive player IDs');
  }
  const star = (await StarsRepo.getAll()).find((s) => s.id === starId);
  if (!star) return fail(404, `Star ${starId} not found`);

  const [allShips, allPlanets] = await Promise.all([ShipsRepo.getAll(), PlanetsRepo.getAll()]);
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));

  const shipsInSystem = allShips.filter((s) => {
    if (s.location_type === 'transit') return false;
    if (s.location_type === 'star') return s.location_id === starId;
    if (s.location_type === 'planet') return planetsById.get(s.location_id)?.star_id === starId;
    return false;
  });

  const ownShips = shipsInSystem.filter((s) => s.owner_id === playerId);
  const ownsPlanetAtStar = allPlanets.some((p) => p.star_id === starId && p.owner_id === playerId);
  if (ownShips.length === 0 && !ownsPlanetAtStar) {
    return fail(403, `Player ${playerId} has no ships or planets at star ${starId}`);
  }

  const presentOwners = new Set<number>();
  for (const p of allPlanets) {
    if (p.star_id === starId && p.owner_id !== null && p.owner_id !== playerId) {
      presentOwners.add(p.owner_id);
    }
  }
  for (const s of shipsInSystem) {
    if (s.owner_id !== playerId) presentOwners.add(s.owner_id);
  }

  const targets = [...new Set(opponentIds.filter((id) => id !== playerId))];
  for (const targetId of targets) {
    if (!presentOwners.has(targetId)) {
      return fail(400, `Player ${targetId} is not present at star ${starId}`);
    }
  }

  for (const targetId of targets) {
    const treaty = await TreatiesRepo.getPlayerTreaty(playerId, targetId);
    if (treaty && !treatyAllowsCombat(treaty.treatyType)) {
      await breakTreatyWithOpponent(playerId, targetId);
    }
  }

  const serialized = serializeAttackTargets(targets);
  const shipsUpdated = await ShipsRepo.setAttackTargets(
    ownShips.map((s) => s.id),
    serialized
  );

  return ok({ ships_updated: shipsUpdated });
}
