import type { FastifyInstance } from 'fastify';
import type { LandColonistsRequest, LandColonistsResponse } from '@mooo/shared';
import { designColonyPodPop } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { computeTechBonuses } from '@mooo/shared';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';

export async function landColonistsRoute(app: FastifyInstance) {
  app.post<{ Body: LandColonistsRequest }>('/api/land_colonists', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, planet_id, ship_ids } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(planet_id) || planet_id <= 0) {
      return reply.status(400).send({ message: 'planet_id is required' });
    }
    if (!Array.isArray(ship_ids) || ship_ids.length === 0 || !ship_ids.every((id) => Number.isInteger(id) && id > 0)) {
      return reply.status(400).send({ message: 'ship_ids must be a non-empty array of positive integers' });
    }

    // Verify target planet is owned by the current player
    const planet = await PlanetsRepo.getById(planet_id);
    if (!planet) {
      return reply.status(404).send({ message: `Planet ${planet_id} not found` });
    }
    if (planet.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: `Planet ${planet_id} does not belong to player ${currentPlayer}` });
    }

    // Get player for colony_multiplier
    const player = await PlayersRepo.getById(currentPlayer);
    const playerTechs = await PlayerTechsRepo.getPlayerTechs(currentPlayer);
    const allTechs = await TechRepo.getAll();
    const techBonuses = computeTechBonuses(allTechs.filter((t) => playerTechs.includes(t.id)));
    const colonyMultiplier = (player?.colony_multiplier ?? 1) * (techBonuses['colony_multiplier'] ?? 1);

    // Validate all ships and accumulate pop
    let popToAdd = 0;
    const shipsToDelete: number[] = [];
    const componentConfigs = await GameConfigRepo.getShipComponents();

    for (const ship_id of ship_ids) {
      const ship = await ShipsRepo.getById(ship_id);
      if (!ship) {
        return reply.status(404).send({ message: `Ship ${ship_id} not found` });
      }
      if (ship.owner_id !== currentPlayer) {
        return reply.status(403).send({ message: `Ship ${ship_id} does not belong to player ${currentPlayer}` });
      }
      if (ship.location_type === 'transit') {
        return reply.status(400).send({ message: `Ship ${ship_id} is in FTL transit` });
      }
      const shipAtStar =
        (ship.location_type === 'star' && ship.location_id === planet.star_id) ||
        (ship.location_type === 'planet' && ship.location_id === planet_id);
      if (!shipAtStar) {
        return reply.status(400).send({ message: `Ship ${ship_id} is not at the planet's star system` });
      }

      const design = await ShipDesignsRepo.getById(ship.design_id);
      if (!design) {
        return reply.status(400).send({ message: `Design for ship ${ship_id} not found` });
      }
      const podPop = designColonyPodPop(design, componentConfigs, colonyMultiplier);
      if (podPop <= 0) {
        return reply.status(400).send({ message: `Ship ${ship_id} has no colony pods` });
      }
      popToAdd += podPop;
      shipsToDelete.push(ship_id);
    }

    // Apply population and delete the ships
    const newPop = (planet.population ?? 0) + popToAdd;
    const effectiveMaxPop = Math.max(0.1, (planet.max_pop ?? 0) - (planet.pollution ?? 0) / 10);
    const clampedPop = Math.min(newPop, effectiveMaxPop);

    await PlanetsRepo.update({ ...planet, population: clampedPop });
    await ShipsRepo.deleteMany(shipsToDelete);

    const response: LandColonistsResponse = {
      message: 'Colonists landed successfully',
      pop_added: clampedPop - (planet.population ?? 0),
    };
    return reply.send(response);
  });
}
