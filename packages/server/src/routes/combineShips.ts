import type { FastifyInstance } from 'fastify';
import { autoFleetName } from '@mooo/shared';
import type { CombineShipsRequest, CombineShipsResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';

export async function combineShipsRoute(app: FastifyInstance) {
  app.post<{ Body: CombineShipsRequest }>('/api/combine_ships', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, ship_ids } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Array.isArray(ship_ids) || ship_ids.length < 2) {
      return reply.status(400).send({ message: 'At least 2 ship_ids are required' });
    }

    const ships = await Promise.all(ship_ids.map((id) => ShipsRepo.getById(id)));
    if (ships.some((s) => !s)) {
      return reply.status(404).send({ message: 'One or more ships not found' });
    }

    const ownedShips = ships.filter((s) => s?.owner_id === currentPlayer);
    if (ownedShips.length !== ships.length) {
      return reply.status(403).send({ message: 'All ships must belong to the current player' });
    }

    const fleetCount = await FleetsRepo.countByOwner(currentPlayer);
    const fleetName = autoFleetName(fleetCount);
    const fleet = await FleetsRepo.insert(currentPlayer, fleetName);

    await ShipsRepo.assignFleet(ship_ids, fleet.id);

    const response: CombineShipsResponse = {
      message: 'Ships combined into fleet',
      fleet_id: fleet.id,
    };
    return reply.send(response);
  });
}
