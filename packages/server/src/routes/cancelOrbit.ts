import type { FastifyInstance } from 'fastify';
import type { CancelOrbitRequest, CancelOrbitResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';

export async function cancelOrbitRoute(app: FastifyInstance) {
  app.post<{ Body: CancelOrbitRequest }>('/api/cancel_orbit', async (request, reply) => {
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
      return reply.status(404).send({ message: `Ship ${ship_id} not found` });
    }
    if (ship.owner_id !== currentPlayer) {
      return reply
        .status(403)
        .send({ message: `Ship ${ship_id} does not belong to player ${currentPlayer}` });
    }
    if (ship.location_type !== 'planet') {
      return reply.status(400).send({ message: `Ship ${ship_id} is not orbiting a planet` });
    }

    const planet = await PlanetsRepo.getById(ship.location_id);
    if (!planet) {
      return reply.status(400).send({ message: `Planet ${ship.location_id} not found` });
    }

    // Move ship back to the star system
    const updated = {
      ...ship,
      location_type: 'star' as const,
      location_id: planet.star_id,
    };
    await ShipsRepo.update(updated);

    const response: CancelOrbitResponse = { message: 'Ship recalled from orbit' };
    return reply.send(response);
  });
}
