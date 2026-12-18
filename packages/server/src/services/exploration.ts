import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import type { Planet, Ship } from '@mooo/shared';

export function visibleStarIdsForPlayer(
  playerId: number,
  planets: Planet[],
  ships: Ship[]
): number[] {
  const planetsById = new Map(planets.map((p) => [p.id, p]));
  const visible = new Set<number>();
  for (const planet of planets) {
    if (planet.owner_id === playerId) visible.add(planet.star_id);
  }
  for (const ship of ships) {
    if (ship.owner_id !== playerId) continue;
    if (ship.location_type === 'star') {
      visible.add(ship.location_id);
    } else if (ship.location_type === 'planet') {
      const planet = planetsById.get(ship.location_id);
      if (planet) visible.add(planet.star_id);
    } else if (ship.location_type === 'transit') {
      visible.add(ship.location_id);
    }
  }
  return [...visible];
}

export async function recordExplorationForPlayer(
  playerId: number,
  preloaded?: { planets?: Planet[]; ships?: Ship[] }
): Promise<void> {
  const [planets, ships] = await Promise.all([
    preloaded?.planets ? Promise.resolve(preloaded.planets) : PlanetsRepo.getAll(),
    preloaded?.ships ? Promise.resolve(preloaded.ships) : ShipsRepo.getAll(),
  ]);
  await ExploredStarsRepo.markExplored(playerId, visibleStarIdsForPlayer(playerId, planets, ships));
}

export async function recordExplorationForAllPlayers(
  playerIds: number[],
  preloaded?: { planets?: Planet[]; ships?: Ship[] }
): Promise<void> {
  const [planets, ships] = await Promise.all([
    preloaded?.planets ? Promise.resolve(preloaded.planets) : PlanetsRepo.getAll(),
    preloaded?.ships ? Promise.resolve(preloaded.ships) : ShipsRepo.getAll(),
  ]);
  for (const playerId of playerIds) {
    await ExploredStarsRepo.markExplored(
      playerId,
      visibleStarIdsForPlayer(playerId, planets, ships)
    );
  }
}
