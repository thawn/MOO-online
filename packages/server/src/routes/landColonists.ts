import type { FastifyInstance } from 'fastify';
import type { LandColonistsRequest, LandColonistsResponse } from '@mooo/shared';
import { landColonists } from '../services/landColonists.js';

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
    if (
      !Array.isArray(ship_ids) ||
      ship_ids.length === 0 ||
      !ship_ids.every((id) => Number.isInteger(id) && id > 0)
    ) {
      return reply
        .status(400)
        .send({ message: 'ship_ids must be a non-empty array of positive integers' });
    }

    const result = await landColonists(currentPlayer, planet_id, ship_ids);
    if (!result.ok) return reply.status(result.status).send({ message: result.message });

    const response: LandColonistsResponse = {
      message: 'Colonists landed successfully',
      pop_added: result.data.pop_added,
    };
    return reply.send(response);
  });
}
