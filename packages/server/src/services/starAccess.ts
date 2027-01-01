import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';

/** True when the player owns a planet at this star. */
export async function playerOwnsPlanetAtStar(playerId: number, starId: number): Promise<boolean> {
  const planets = await PlanetsRepo.getByStarId(starId);
  return planets.some((p) => p.owner_id === playerId);
}

/** True when the player owns a planet or has a stationed ship at this star. */
export async function playerHasStarPresence(playerId: number, starId: number): Promise<boolean> {
  const [planets, ships] = await Promise.all([
    PlanetsRepo.getByStarId(starId),
    ShipsRepo.getByOwner(playerId),
  ]);
  if (planets.length === 0) return false;
  if (planets.some((p) => p.owner_id === playerId)) return true;
  const planetIds = new Set(planets.map((p) => p.id));
  return ships.some(
    (ship) =>
      (ship.location_type === 'star' && ship.location_id === starId) ||
      (ship.location_type === 'planet' && planetIds.has(ship.location_id))
  );
}

export async function starExists(starId: number): Promise<boolean> {
  const stars = await StarsRepo.getAll();
  return stars.some((star) => star.id === starId);
}
