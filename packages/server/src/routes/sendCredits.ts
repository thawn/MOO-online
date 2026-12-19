import type { FastifyInstance } from 'fastify';
import type { SendCreditsRequest, SendCreditsResponse } from '@mooo/shared';
import { sendCredits } from '../services/sendCredits.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function sendCreditsRoute(app: FastifyInstance) {
  app.post<{ Body: SendCreditsRequest }>('/api/send_credits', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const opponentId = validatePositiveInt(body.value.opponentId, 'opponentId');
    if (!opponentId.ok) return sendValidationError(reply, opponentId);
    const amount = Number(body.value.amount);

    const result = await sendCredits(currentPlayer.value, opponentId.value, amount);
    return sendServiceResult(reply, result, (data): SendCreditsResponse => ({
      message: `${amount} credits sent to player ${opponentId.value}`,
      creditsRemaining: data.creditsRemaining,
      standingDelta: data.standingDelta,
    }));
  });
}
