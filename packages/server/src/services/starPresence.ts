import { getPresentOwnersAtStar, treatyAllowsCombat } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';

export interface StarPresence {
  presentOwners: number[];
  protectedOwners: number[];
}

/**
 * Load all opponent owners present in a star system and the subset protected
 * by a NAP+ treaty with the given player.
 */
export async function loadStarPresence(playerId: number, starId: number): Promise<StarPresence> {
  const [planets, ships] = await Promise.all([PlanetsRepo.getAll(), ShipsRepo.getAll()]);
  const presentOwners = getPresentOwnersAtStar(starId, playerId, planets, ships);
  const treaties = await Promise.all(
    presentOwners.map((id) => TreatiesRepo.getPlayerTreaty(playerId, id))
  );
  const protectedOwners = presentOwners.filter(
    (_, i) => treaties[i] && !treatyAllowsCombat(treaties[i]!.treatyType)
  );
  return { presentOwners, protectedOwners };
}

export async function protectedOwnersAtStar(playerId: number, starId: number): Promise<number[]> {
  return (await loadStarPresence(playerId, starId)).protectedOwners;
}
