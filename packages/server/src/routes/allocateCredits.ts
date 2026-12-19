import type { FastifyInstance } from 'fastify';
import type { AllocateCreditsRequest, AllocateCreditsResponse } from '@mooo/shared';
import { allocateCredits } from '../services/allocateCredits.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function allocateCreditsRoute(app: FastifyInstance) {
  app.post<{ Body: AllocateCreditsRequest }>('/api/allocate_credits', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const queueItemId = validatePositiveInt(body.value.queue_item_id, 'queue_item_id');
    if (!queueItemId.ok) return sendValidationError(reply, queueItemId);

    const result = await allocateCredits(currentPlayer.value, queueItemId.value);
    return sendServiceResult<{ creditsNeeded: number; creditsRemaining: number }>(
      reply,
      result,
      (data): AllocateCreditsResponse => ({
        message: `Ship bought for ${data.creditsNeeded} credits`,
        credits_remaining: data.creditsRemaining,
      })
    );
  });
}
