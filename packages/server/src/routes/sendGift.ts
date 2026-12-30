import type { FastifyInstance } from 'fastify';
import type { SendGiftRequest, SendGiftResponse, TreatySweeteners } from '@mooo/shared';
import { sendGift } from '../services/sendGift.js';
import { sendValidationError, validateBody, validatePositiveInt } from './helpers.js';

export async function sendGiftRoute(app: FastifyInstance) {
  app.post<{ Body: SendGiftRequest }>('/api/send_gift', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const opponentId = validatePositiveInt(body.value.opponentId, 'opponentId');
    if (!opponentId.ok) return sendValidationError(reply, opponentId);
    const rawSweeteners = (body.value as { sweeteners?: unknown }).sweeteners;
    if (!rawSweeteners || typeof rawSweeteners !== 'object' || Array.isArray(rawSweeteners)) {
      return reply.status(400).send({ message: 'sweeteners is required' });
    }

    const result = await sendGift(
      currentPlayer.value,
      opponentId.value,
      rawSweeteners as Partial<TreatySweeteners>
    );
    if (!result.ok) return reply.status(result.status).send({ message: result.message });

    const response: SendGiftResponse = {
      message: `Gift sent. Standing ${result.data.standingDelta}.`,
      standingDelta: result.data.standingDelta,
    };
    return reply.send(response);
  });
}
