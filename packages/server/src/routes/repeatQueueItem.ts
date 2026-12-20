import type { FastifyInstance } from 'fastify';
import type { BuildShipResponse, RepeatQueueItemRequest } from '@mooo/shared';
import { repeatQueueItem } from '../services/repeatQueueItem.js';

export async function repeatQueueItemRoute(app: FastifyInstance) {
  app.post<{ Body: RepeatQueueItemRequest }>('/api/repeat_queue_item', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, star_id, target_owner_ids, treaty_authorization } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(star_id) || star_id <= 0) {
      return reply.status(400).send({ message: 'star_id is required' });
    }

    const result = await repeatQueueItem(
      currentPlayer,
      star_id,
      target_owner_ids,
      treaty_authorization
    );
    if (!result.ok)
      return reply.status(result.status).send({
        message: result.message,
        ...('treaty_conflict' in result ? { treaty_conflict: result.treaty_conflict } : {}),
      });

    const response: BuildShipResponse = {
      message: 'Repeat item added to queue',
      queue_item_id: result.data.queue_item_id,
    };
    return reply.send(response);
  });
}
