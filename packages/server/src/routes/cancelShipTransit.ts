import type { FastifyInstance } from 'fastify';
import type { CancelShipTransitRequest, CancelShipTransitResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';

export async function cancelShipTransitRoute(app: FastifyInstance) {
  app.post<{ Body: CancelShipTransitRequest }>(
    '/api/cancel_ship_transit',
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

      const ship = await ShipsRepo.getById(ship_id);
      if (!ship) {
        return reply.status(404).send({ message: `Ship ${ship_id} not found` });
      }
      if (ship.owner_id !== currentPlayer) {
        return reply
          .status(403)
          .send({ message: `Ship ${ship_id} does not belong to player ${currentPlayer}` });
      }
      const player = await PlayersRepo.getById(currentPlayer);
      if (!player || player.can_redirect_ships !== 1) {
        return reply
          .status(403)
          .send({ message: 'Remote Redirect technology required to cancel transit' });
      }
      if (ship.location_type !== 'transit') {
        return reply.status(400).send({ message: `Ship ${ship_id} is not in transit` });
      }

      // Return ship to origin star (location_id is origin_star_id while in transit)
      const updated = {
        ...ship,
        location_type: 'star' as const,
        // location_id stays as-is (origin star)
        dest_star_id: null,
        transit_progress: 0,
      };
      await ShipsRepo.update(updated);

      const response: CancelShipTransitResponse = { message: 'Ship transit cancelled' };
      return reply.send(response);
    }
  );
}
