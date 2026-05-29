import type { FastifyInstance } from 'fastify';
import type { RemoveFromFleetRequest, RemoveFromFleetResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';

export async function removeFromFleetRoute(app: FastifyInstance) {
  app.post<{ Body: RemoveFromFleetRequest }>('/api/remove_from_fleet', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, ship_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(ship_id) || ship_id <= 0) {
      return reply.status(400).send({ message: 'ship_id is required' });
    }

    const ship = await ShipsRepo.getById(ship_id);
    if (!ship) {
      return reply.status(404).send({ message: 'Ship not found' });
    }
    if (ship.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: 'Ship does not belong to the current player' });
    }
    if (ship.fleet_id == null) {
      return reply.status(400).send({ message: 'Ship is not in a fleet' });
    }

    await ShipsRepo.unassignFleet(ship_id);

    const response: RemoveFromFleetResponse = { message: 'Ship removed from fleet' };
    return reply.send(response);
  });
}
