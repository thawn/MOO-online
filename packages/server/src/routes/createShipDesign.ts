import type { FastifyInstance } from 'fastify';
import type { CreateShipDesignRequest, CreateShipDesignResponse } from '@mooo/shared';
import { createShipDesign } from '../services/createShipDesign.js';

export async function createShipDesignRoute(app: FastifyInstance) {
  app.post<{ Body: CreateShipDesignRequest }>('/api/create_ship_design', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, name, hull_size, components } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    const result = await createShipDesign(currentPlayer, name, hull_size, components);
    if (!result.ok) return reply.status(result.status).send({ message: result.message });

    const response: CreateShipDesignResponse = {
      message: 'Ship design created',
      design: result.data.design,
    };
    return reply.send(response);
  });
}
