import type { FastifyInstance } from 'fastify';
import type { DeleteShipDesignRequest, DeleteShipDesignResponse } from '@mooo/shared';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';

export async function deleteShipDesignRoute(app: FastifyInstance) {
  app.post<{ Body: DeleteShipDesignRequest }>('/api/delete_ship_design', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, design_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(design_id) || design_id <= 0) {
      return reply.status(400).send({ message: 'design_id is required' });
    }

    try {
      await ShipDesignsRepo.deleteById(design_id, currentPlayer);
      const response: DeleteShipDesignResponse = {
        message: 'Ship design deleted',
        design_id,
      };
      return reply.send(response);
    } catch (err) {
      if (err instanceof Error && err.message.includes('not found')) {
        return reply.status(404).send({ message: err.message });
      }
      return reply.status(500).send({ message: 'Failed to delete design' });
    }
  });
}
