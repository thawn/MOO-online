import type { FastifyInstance } from 'fastify';
import type { ColonizeRequest, ColonizeResponse } from '@mooo/shared';
import { colonize } from '../services/colonize.js';

export async function colonizeRoute(app: FastifyInstance) {
  app.post<{ Body: ColonizeRequest }>('/api/colonize', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, ship_id, planet_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(ship_id) || ship_id <= 0) {
      return reply.status(400).send({ message: 'ship_id is required' });
    }
    if (!Number.isInteger(planet_id) || planet_id <= 0) {
      return reply.status(400).send({ message: 'planet_id is required' });
    }

    const result = await colonize(currentPlayer, ship_id, planet_id);
    if (!result.ok) return reply.status(result.status).send({ message: result.message });

    const response: ColonizeResponse = { message: 'Planet colonized successfully' };
    return reply.send(response);
  });
}
