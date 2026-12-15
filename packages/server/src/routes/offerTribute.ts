import type { FastifyInstance } from 'fastify';
import type { OfferTributeRequest, OfferTributeResponse } from '@mooo/shared';
import { offerTribute } from '../services/offerTribute.js';

export async function offerTributeRoute(app: FastifyInstance) {
  app.post<{ Body: OfferTributeRequest }>('/api/offer_tribute', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, opponentId, amountPerTurn, duration } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(opponentId) || opponentId <= 0) {
      return reply.status(400).send({ message: 'opponentId is required' });
    }

    const result = await offerTribute(currentPlayer, opponentId, amountPerTurn, duration);

    if (!result.ok) {
      return reply.status(result.status).send({ message: result.message });
    }

    const response: OfferTributeResponse = {
      message: `Tribute agreement established: ${result.data.perTurnCredits} credits/turn for ${result.data.duration} turns. Immediate standing +${result.data.immediateStandingDelta}.`,
      immediateStandingDelta: result.data.immediateStandingDelta,
      perTurnStandingDelta: result.data.perTurnStandingDelta,
      perTurnCredits: result.data.perTurnCredits,
      duration: result.data.duration,
    };
    return reply.send(response);
  });
}
