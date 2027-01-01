import type { FastifyInstance } from 'fastify';
import type { ToggleDefendOnlyRequest, ToggleDefendOnlyResponse } from '@mooo/shared';
import { setDefendOnly } from '../services/defendOnly.js';
import { sendServiceResult } from './helpers.js';

export async function toggleDefendOnlyRoute(app: FastifyInstance) {
  app.post<{ Body: ToggleDefendOnlyRequest }>('/api/toggle_defend_only', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, star_id, active } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(star_id) || star_id <= 0) {
      return reply.status(400).send({ message: 'star_id is required' });
    }
    if (typeof active !== 'boolean') {
      return reply.status(400).send({ message: 'active (boolean) is required' });
    }

    const result = await setDefendOnly(currentPlayer, star_id, active);
    return sendServiceResult(reply, result, ({ starUpdated }): ToggleDefendOnlyResponse => ({
      message: active
        ? `Defend only activated at star ${star_id}`
        : `Defend only deactivated at star ${star_id}`,
      star_updated: starUpdated,
    }));
  });
}
