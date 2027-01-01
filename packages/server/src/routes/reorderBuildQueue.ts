import type { FastifyInstance } from 'fastify';
import type { ReorderBuildQueueRequest, ReorderBuildQueueResponse } from '@mooo/shared';
import { reorderBuildQueue } from '../services/reorderBuildQueue.js';
import { sendServiceResult } from './helpers.js';

export async function reorderBuildQueueRoute(app: FastifyInstance) {
  app.post<{ Body: ReorderBuildQueueRequest }>(
    '/api/reorder_build_queue',
    async (request, reply) => {
      if (!request.body || typeof request.body !== 'object') {
        return reply.status(400).send({ message: 'Request body is required' });
      }
      const { currentPlayer, star_id, ordered_ids } = request.body;

      if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
        return reply.status(400).send({ message: 'currentPlayer is required' });
      }
      if (!Number.isInteger(star_id) || star_id <= 0) {
        return reply.status(400).send({ message: 'star_id is required' });
      }
      if (!Array.isArray(ordered_ids) || ordered_ids.length === 0) {
        return reply.status(400).send({ message: 'ordered_ids must be a non-empty array' });
      }
      if (!ordered_ids.every((id) => Number.isInteger(id) && id > 0)) {
        return reply.status(400).send({ message: 'ordered_ids must contain positive integers' });
      }

      const result = await reorderBuildQueue(currentPlayer, star_id, ordered_ids);
      return sendServiceResult(reply, result, (): ReorderBuildQueueResponse => ({
        message: 'Build queue reordered',
      }));
    }
  );
}
