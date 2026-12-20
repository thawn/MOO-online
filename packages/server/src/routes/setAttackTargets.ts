import type { FastifyInstance } from 'fastify';
import type { SetAttackTargetsRequest, SetAttackTargetsResponse } from '@mooo/shared';
import { setAttackTargets } from '../services/attackTargets.js';

export async function setAttackTargetsRoute(app: FastifyInstance) {
  app.post<{ Body: SetAttackTargetsRequest }>('/api/set_attack_targets', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, star_id, opponent_ids } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(star_id) || star_id <= 0) {
      return reply.status(400).send({ message: 'star_id is required' });
    }

    const result = await setAttackTargets(currentPlayer, star_id, opponent_ids ?? []);
    if (!result.ok) return reply.status(result.status).send({ message: result.message });

    const response: SetAttackTargetsResponse = {
      message: `Attack targets set for star ${star_id}`,
      ships_updated: result.data.ships_updated,
    };
    return reply.send(response);
  });
}
