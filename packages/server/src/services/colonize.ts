import {
  designHasColonyBase,
  isEnvironmentColonizable,
  isPlayerBlockadedAtStar,
  designColonyBasePop,
  computeTechBonuses,
  effectivePlayerStat,
} from '@mooo/shared';
import { recordExplorationForPlayer } from './exploration.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { ok, fail } from './types.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { enrichShips, loadShipViewContext } from './shipView.js';
import type { ServiceResult } from './types.js';

export async function colonize(
  playerId: number,
  shipId: number,
  planetId: number
): Promise<ServiceResult> {
  const view = await loadShipViewContext();
  const ship = view.ships.find((s) => s.id === shipId);
  if (!ship) return fail(404, `Ship ${shipId} not found`);
  if (ship.owner_id !== playerId)
    return fail(403, `Ship ${shipId} does not belong to player ${playerId}`);
  if (ship.location_type === 'transit')
    return fail(400, 'Cannot colonize while ship is in FTL transit');

  const planet = await PlanetsRepo.getById(planetId);
  if (!planet) return fail(404, `Planet ${planetId} not found`);
  if (planet.owner_id !== null) return fail(400, 'Planet is already colonized');

  const design = view.designsById.get(ship.design_id);
  if (!design) return fail(400, 'Ship design not found');
  if (!designHasColonyBase(design))
    return fail(400, 'Cannot colonize — ship does not have a colony base');

  const player = await PlayersRepo.getById(playerId);
  if (!player) return fail(404, `Player ${playerId} not found`);
  if (!isEnvironmentColonizable(planet.environment, player))
    return fail(400, `Cannot colonize environment '${planet.environment}'`);

  const shipAtStar =
    (ship.location_type === 'star' && ship.location_id === planet.star_id) ||
    (ship.location_type === 'planet' && ship.location_id === planetId);
  if (!shipAtStar) return fail(400, "Ship is not at the planet's star system");

  const config = await loadConfigSnapshot();
  const componentConfigs = config.componentConfigs;
  const enrichedShips = enrichShips(view.ships, view.designsById, view.planetsById);
  if (isPlayerBlockadedAtStar(enrichedShips, planet.star_id, playerId, componentConfigs))
    return fail(403, 'Cannot colonize — this star system is under enemy blockade');

  const playerTechs = await PlayerTechsRepo.getPlayerTechs(playerId);
  const techBonuses = computeTechBonuses(config.allTechs.filter((t) => playerTechs.includes(t.id)));
  const effectiveColonyMult = effectivePlayerStat(player, 'colony_multiplier', techBonuses);
  const { pop: colonizePop, factories: colonizeFactories } = designColonyBasePop(
    componentConfigs,
    effectiveColonyMult
  );

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    await PlanetsRepo.update({
      ...planet,
      owner_id: playerId,
      population: colonizePop,
      industry: colonizeFactories,
    });
    await ShipsRepo.deleteById(shipId);
  });
  await recordExplorationForPlayer(playerId);

  return ok();
}
