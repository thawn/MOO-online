import type { FastifyInstance } from 'fastify';
import type { TradeTechRequest, TradeTechResponse } from '@mooo/shared';
import { tradeTech } from '../services/tradeTech.js';

export async function tradeTechRoute(app: FastifyInstance) {
  app.post<{ Body: TradeTechRequest }>('/api/trade_tech', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, opponentId, techIdWanted, techIdOffered, creditAmount } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(opponentId) || opponentId <= 0) {
      return reply.status(400).send({ message: 'opponentId is required' });
    }
    if (!Number.isInteger(techIdWanted) || techIdWanted <= 0) {
      return reply.status(400).send({ message: 'techIdWanted is required' });
    }
    if (!Number.isInteger(techIdOffered) || techIdOffered <= 0) {
      return reply.status(400).send({ message: 'techIdOffered is required' });
    }

    const creditAmt = creditAmount ?? 0;

    const result = await tradeTech(
      currentPlayer,
      opponentId,
      techIdWanted,
      techIdOffered,
      creditAmt
    );

    if (!result.ok) {
      return reply.status(result.status).send({ message: result.message });
    }

    const response: TradeTechResponse = {
      message: result.data.accepted
        ? `Trade accepted: received ${result.data.techRequested}, offered ${result.data.techOffered}`
        : `Trade rejected. ${result.data.minCreditsNeeded !== undefined ? `Need at least ${result.data.minCreditsNeeded} credits to sweeten.` : ''}`,
      accepted: result.data.accepted,
      techRequested: result.data.techRequested,
      techOffered: result.data.techOffered,
      standingDelta: result.data.standingDelta,
      opponentStandingDelta: result.data.opponentStandingDelta,
      creditsSpent: result.data.creditsSpent,
      minCreditsNeeded: result.data.minCreditsNeeded,
    };
    return reply.send(response);
  });
}
