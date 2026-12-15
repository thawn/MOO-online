import type { FastifyInstance } from 'fastify';
import type { BreakTributeRequest, BreakTributeResponse } from '@mooo/shared';
import { breakTribute } from '../services/breakTribute.js';

export async function breakTributeRoute(app: FastifyInstance) {
  app.post<{ Body: BreakTributeRequest }>('/api/break_tribute', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, opponentId } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(opponentId) || opponentId <= 0) {
      return reply.status(400).send({ message: 'opponentId is required' });
    }

    const result = await breakTribute(currentPlayer, opponentId);

    if (!result.ok) {
      return reply.status(result.status).send({ message: result.message });
    }

    const response: BreakTributeResponse = {
      message: `Tribute agreement broken. Standing penalty: ${result.data.penalty}.`,
      penalty: result.data.penalty,
    };
    return reply.send(response);
  });
}
