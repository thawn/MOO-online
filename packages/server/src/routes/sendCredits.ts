import type { FastifyInstance } from 'fastify';
import type { SendCreditsRequest, SendCreditsResponse } from '@mooo/shared';
import { sendCredits } from '../services/sendCredits.js';

export async function sendCreditsRoute(app: FastifyInstance) {
  app.post<{ Body: SendCreditsRequest }>('/api/send_credits', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, opponentId, amount } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(opponentId) || opponentId <= 0) {
      return reply.status(400).send({ message: 'opponentId is required' });
    }

    const result = await sendCredits(currentPlayer, opponentId, amount);

    if (!result.ok) {
      return reply.status(result.status).send({ message: result.message });
    }

    const response: SendCreditsResponse = {
      message: `${amount} credits sent to player ${opponentId}`,
      creditsRemaining: result.data.creditsRemaining,
      standingDelta: result.data.standingDelta,
    };
    return reply.send(response);
  });
}
