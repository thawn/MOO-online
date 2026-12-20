import type { FastifyInstance } from 'fastify';
import type { MoveShipRequest, MoveShipResponse } from '@mooo/shared';
import { moveShip } from '../services/moveShip.js';

export async function moveShipRoute(app: FastifyInstance) {
  app.post<{ Body: MoveShipRequest }>('/api/move_ship', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const {
      currentPlayer,
      ship_id,
      dest_star_id,
      dest_planet_id,
      ignore_treaty,
      detach_from_fleet,
      target_owner_ids,
    } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(ship_id) || ship_id <= 0) {
      return reply.status(400).send({ message: 'ship_id is required' });
    }

    const result = await moveShip(
      currentPlayer,
      ship_id,
      dest_star_id,
      dest_planet_id,
      ignore_treaty,
      detach_from_fleet,
      target_owner_ids
    );
    if (!result.ok)
      return reply.status(result.status).send({
        message: result.message,
        ...('treaty_conflict' in result ? { treaty_conflict: result.treaty_conflict } : {}),
      });

    const response: MoveShipResponse = { message: 'Ship move order accepted' };
    return reply.send(response);
  });
}
