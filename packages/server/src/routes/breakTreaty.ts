import type { FastifyInstance } from 'fastify';
import type { BreakTreatyRequest, BreakTreatyResponse } from '@mooo/shared';
import { breakTreaty } from '../services/breakTreaty.js';

export async function breakTreatyRoute(app: FastifyInstance) {
  app.post<{ Body: BreakTreatyRequest }>('/api/break_treaty', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }

    const { currentPlayer, opponentId, treatyType } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'Valid currentPlayer is required' });
    }
    if (!Number.isInteger(opponentId) || opponentId <= 0) {
      return reply.status(400).send({ message: 'Valid opponentId is required' });
    }

    if (treatyType !== undefined && treatyType !== 'trade') {
      return reply.status(400).send({ message: 'Invalid treaty type' });
    }
    const result = await breakTreaty(currentPlayer, opponentId, treatyType);

    if (!result.ok) {
      return reply.status(result.status).send({ message: result.message });
    }

    const response: BreakTreatyResponse = {
      message: `Treaty broken. Standing ${result.data.penalty}.`,
      penalty: result.data.penalty,
    };
    return reply.send(response);
  });
}
