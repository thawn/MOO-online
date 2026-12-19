import type { FastifyInstance } from 'fastify';
import type { StoreUserInputRequest, StoreUserInputResponse } from '@mooo/shared';
import { storeUserInput } from '../services/userInput.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function userInputRoute(app: FastifyInstance) {
  app.post<{ Body: StoreUserInputRequest }>('/api/store_user_input', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);

    const result = await storeUserInput(currentPlayer.value, body.value);
    return sendServiceResult(reply, result, (data): StoreUserInputResponse => ({
      message: `Updated ${data.totalUpdated} rows.`,
      data: data.totalUpdated,
      details: data.details,
    }));
  });
}
