import {
  designHasColonyBase,
  isEnvironmentColonizable,
  isPlayerBlockadedAtStar,
  designColonyBasePop,
  computeTechBonuses,
} from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

export async function colonize(
  playerId: number,
  shipId: number,
  planetId: number
): Promise<ServiceResult> {
  const ship = await ShipsRepo.getById(shipId);
  if (!ship) return fail(404, `Ship ${shipId} not found`);
  if (ship.owner_id !== playerId)
    return fail(403, `Ship ${shipId} does not belong to player ${playerId}`);
  if (ship.location_type === 'transit')
    return fail(400, 'Cannot colonize while ship is in FTL transit');

  const planet = await PlanetsRepo.getById(planetId);
  if (!planet) return fail(404, `Planet ${planetId} not found`);
  if (planet.owner_id !== null) return fail(400, 'Planet is already colonized');

  const design = await ShipDesignsRepo.getById(ship.design_id);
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

  const componentConfigs = await GameConfigRepo.getShipComponents();
  const allShips = await ShipsRepo.getAll();
  const allDesigns = await ShipDesignsRepo.getAll();
  const designsById = new Map(allDesigns.map((d) => [d.id, d]));
  const enrichedShips = allShips.map((s) => ({ ...s, design: designsById.get(s.design_id) }));
  if (isPlayerBlockadedAtStar(enrichedShips, planet.star_id, playerId, componentConfigs))
    return fail(403, 'Cannot colonize — this star system is under enemy blockade');

  const playerTechs = await PlayerTechsRepo.getPlayerTechs(playerId);
  const allTechs = await TechRepo.getAll();
  const techBonuses = computeTechBonuses(allTechs.filter((t) => playerTechs.includes(t.id)));
  const effectiveColonyMult =
    (player.colony_multiplier ?? 1) * (techBonuses['colony_multiplier'] ?? 1);
  const { pop: colonizePop, factories: colonizeFactories } = designColonyBasePop(
    componentConfigs,
    effectiveColonyMult
  );

  await PlanetsRepo.update({
    ...planet,
    owner_id: playerId,
    population: colonizePop,
    industry: colonizeFactories,
  });
  await ShipsRepo.deleteById(shipId);

  return ok();
}
