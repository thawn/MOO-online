import type { FastifyInstance } from 'fastify';
import type { CancelSendsRequest, CancelSendsResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';

export async function cancelSendsRoute(app: FastifyInstance) {
  app.post<{ Body: CancelSendsRequest }>('/api/cancel_sends', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, type, fleet_id, ship_ids } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (type !== 'transit' && type !== 'orbit') {
      return reply.status(400).send({ message: 'type must be "transit" or "orbit"' });
    }

    if (type === 'transit') {
      if (!Number.isInteger(fleet_id ?? 0) || (fleet_id ?? 0) <= 0) {
        return reply.status(400).send({ message: 'fleet_id is required for transit type' });
      }
      const fid = fleet_id!;
      const player = await PlayersRepo.getById(currentPlayer);
      if (!player) {
        return reply.status(404).send({ message: `Player ${currentPlayer} not found` });
      }

      let cancelledCount = 0;

      // Always cancel dispatched ships (no tech required)
      cancelledCount += await ShipsRepo.cancelDispatchedByFleet(fid, currentPlayer);

      // Cancel regular transit only if player has redirect tech
      if (player.can_redirect_ships === 1) {
        cancelledCount += await ShipsRepo.cancelRegularTransitByFleet(fid, currentPlayer);
      }

      const response: CancelSendsResponse = {
        message:
          cancelledCount > 0
            ? `Cancelled ${cancelledCount} ship${cancelledCount > 1 ? 's' : ''} from transit`
            : 'No ships to cancel in this fleet',
        cancelled_count: cancelledCount,
      };
      return reply.send(response);
    }

    // type === 'orbit'
    if (!Array.isArray(ship_ids) || ship_ids.length === 0) {
      return reply.status(400).send({ message: 'ship_ids is required for orbit type' });
    }

    const cancelledCount = await ShipsRepo.cancelOrbitsByIds(ship_ids, currentPlayer);

    const response: CancelSendsResponse = {
      message:
        cancelledCount > 0
          ? `Cancelled ${cancelledCount} ship${cancelledCount > 1 ? 's' : ''} from orbit`
          : 'No ships to cancel from orbit',
      cancelled_count: cancelledCount,
    };
    return reply.send(response);
  });
}
