import type { FastifyInstance } from 'fastify';
import type { RemoveBuildQueueItemRequest, RemoveBuildQueueItemResponse } from '@mooo/shared';
import { removeBuildQueueItem } from '../services/removeBuildQueueItem.js';
import { sendServiceResult } from './helpers.js';

export async function removeBuildQueueItemRoute(app: FastifyInstance) {
  app.post<{ Body: RemoveBuildQueueItemRequest }>(
    '/api/remove_build_queue_item',
    async (request, reply) => {
      if (!request.body || typeof request.body !== 'object') {
        return reply.status(400).send({ message: 'Request body is required' });
      }
      const { currentPlayer, queue_item_id } = request.body;

      if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
        return reply.status(400).send({ message: 'currentPlayer is required' });
      }
      if (!Number.isInteger(queue_item_id) || queue_item_id <= 0) {
        return reply.status(400).send({ message: 'queue_item_id is required' });
      }

      const result = await removeBuildQueueItem(currentPlayer, queue_item_id);
      return sendServiceResult(reply, result, (): RemoveBuildQueueItemResponse => ({
        message: 'Queue item removed',
      }));
    }
  );
}
