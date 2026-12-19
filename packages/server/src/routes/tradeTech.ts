import type { FastifyInstance } from 'fastify';
import type { TradeTechRequest, TradeTechResponse } from '@mooo/shared';
import { tradeTech } from '../services/tradeTech.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function tradeTechRoute(app: FastifyInstance) {
  app.post<{ Body: TradeTechRequest }>('/api/trade_tech', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const opponentId = validatePositiveInt(body.value.opponentId, 'opponentId');
    if (!opponentId.ok) return sendValidationError(reply, opponentId);
    const techIdWanted = validatePositiveInt(body.value.techIdWanted, 'techIdWanted');
    if (!techIdWanted.ok) return sendValidationError(reply, techIdWanted);
    const techIdOffered = validatePositiveInt(body.value.techIdOffered, 'techIdOffered');
    if (!techIdOffered.ok) return sendValidationError(reply, techIdOffered);
    const creditAmt = Number(body.value.creditAmount ?? 0);

    const result = await tradeTech(
      currentPlayer.value,
      opponentId.value,
      techIdWanted.value,
      techIdOffered.value,
      creditAmt
    );
    if (!result.ok) return sendServiceResult(reply, result);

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
