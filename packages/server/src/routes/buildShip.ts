import type { FastifyInstance } from 'fastify';
import type { BuildShipRequest, BuildShipResponse } from '@mooo/shared';
import { buildShip } from '../services/buildShip.js';
import { sendServiceResult } from './helpers.js';

export async function buildShipRoute(app: FastifyInstance) {
  app.post<{ Body: BuildShipRequest }>('/api/build_ship', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, star_id, design_id, target_owner_ids, treaty_authorization } =
      request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(star_id) || star_id <= 0) {
      return reply.status(400).send({ message: 'star_id is required' });
    }
    if (!Number.isInteger(design_id) || design_id <= 0) {
      return reply.status(400).send({ message: 'design_id is required' });
    }

    const result = await buildShip(
      currentPlayer,
      star_id,
      design_id,
      target_owner_ids,
      treaty_authorization
    );
    return sendServiceResult(reply, result, (data): BuildShipResponse => ({
      message: 'Ship queued for production',
      queue_item_id: data.queue_item_id,
    }));
  });
}
