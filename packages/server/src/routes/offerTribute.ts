import type { FastifyInstance } from 'fastify';
import type { OfferTributeRequest, OfferTributeResponse } from '@mooo/shared';
import { offerTribute } from '../services/offerTribute.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function offerTributeRoute(app: FastifyInstance) {
  app.post<{ Body: OfferTributeRequest }>('/api/offer_tribute', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const opponentId = validatePositiveInt(body.value.opponentId, 'opponentId');
    if (!opponentId.ok) return sendValidationError(reply, opponentId);

    const result = await offerTribute(
      currentPlayer.value,
      opponentId.value,
      Number(body.value.amountPerTurn),
      Number(body.value.duration)
    );
    return sendServiceResult(reply, result, (data): OfferTributeResponse => ({
      message: `Tribute agreement established: ${data.perTurnCredits} credits/turn for ${data.duration} turns. Immediate standing +${data.immediateStandingDelta}.`,
      immediateStandingDelta: data.immediateStandingDelta,
      perTurnStandingDelta: data.perTurnStandingDelta,
      perTurnCredits: data.perTurnCredits,
      duration: data.duration,
    }));
  });
}
