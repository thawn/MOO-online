import type { FastifyInstance } from 'fastify';
import type { CancelDispatchedShipRequest, CancelDispatchedShipResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';

export async function cancelDispatchedShipRoute(app: FastifyInstance) {
  app.post<{ Body: CancelDispatchedShipRequest }>(
    '/api/cancel_dispatched_ship',
    async (request, reply) => {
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

      const deleted = await ShipsRepo.cancelDispatched(ship_id, currentPlayer);
      if (!deleted) {
        // Could be: not found, wrong owner, or already past the dispatch turn
        const ship = await ShipsRepo.getById(ship_id);
        if (!ship) {
          return reply.status(404).send({ message: `Ship ${ship_id} not found` });
        }
        if (ship.owner_id !== currentPlayer) {
          return reply
            .status(403)
            .send({ message: `Ship ${ship_id} does not belong to player ${currentPlayer}` });
        }
        return reply
          .status(400)
          .send({ message: `Ship ${ship_id} cannot be cancelled (not dispatched this turn)` });
      }

      const response: CancelDispatchedShipResponse = { message: 'Ship dispatch cancelled' };
      return reply.send(response);
    }
  );
}
