import {
  designColonyPodPop,
  computeTechBonuses,
  effectiveMaxPop,
  effectivePlayerStat,
} from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

export async function landColonists(
  playerId: number,
  planetId: number,
  shipIds: number[]
): Promise<ServiceResult<{ pop_added: number }>> {
  if (!Array.isArray(shipIds) || shipIds.length === 0)
    return fail(400, 'ship_ids must be a non-empty array');

  const planet = await PlanetsRepo.getById(planetId);
  if (!planet) return fail(404, `Planet ${planetId} not found`);
  if (planet.owner_id !== playerId)
    return fail(403, `Planet ${planetId} does not belong to player ${playerId}`);

  const player = await PlayersRepo.getById(playerId);
  const playerTechs = await PlayerTechsRepo.getPlayerTechs(playerId);
  const config = await loadConfigSnapshot();
  const techBonuses = computeTechBonuses(config.allTechs.filter((t) => playerTechs.includes(t.id)));
  const colonyMultiplier = player
    ? effectivePlayerStat(player, 'colony_multiplier', techBonuses)
    : (techBonuses['colony_multiplier'] ?? 1);
  const componentConfigs = config.componentConfigs;

  let popToAdd = 0;
  const shipsToDelete: number[] = [];

  for (const shipId of shipIds) {
    const ship = await ShipsRepo.getById(shipId);
    if (!ship) return fail(404, `Ship ${shipId} not found`);
    if (ship.owner_id !== playerId)
      return fail(403, `Ship ${shipId} does not belong to player ${playerId}`);
    if (ship.location_type === 'transit') return fail(400, `Ship ${shipId} is in FTL transit`);

    const shipAtStar =
      (ship.location_type === 'star' && ship.location_id === planet.star_id) ||
      (ship.location_type === 'planet' && ship.location_id === planetId);
    if (!shipAtStar) return fail(400, `Ship ${shipId} is not at the planet's star system`);

    const design = await ShipDesignsRepo.getById(ship.design_id);
    if (!design) return fail(400, `Design for ship ${shipId} not found`);

    const podPop = designColonyPodPop(design, componentConfigs, colonyMultiplier);
    if (podPop <= 0) return fail(400, `Ship ${shipId} has no colony pods`);

    popToAdd += podPop;
    shipsToDelete.push(shipId);
  }

  const newPop = (planet.population ?? 0) + popToAdd;
  const effMaxPop = effectiveMaxPop(planet);
  const clampedPop = Math.min(newPop, effMaxPop);

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    await PlanetsRepo.update({ ...planet, population: clampedPop });
    await ShipsRepo.deleteMany(shipsToDelete);
  });

  return ok({ pop_added: clampedPop - (planet.population ?? 0) });
}
