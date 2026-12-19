import type { FastifyInstance } from 'fastify';
import type { RemoveFromFleetRequest, RemoveFromFleetResponse } from '@mooo/shared';
import { removeFromFleet } from '../services/fleet.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function removeFromFleetRoute(app: FastifyInstance) {
  app.post<{ Body: RemoveFromFleetRequest }>('/api/remove_from_fleet', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const shipId = validatePositiveInt(body.value.ship_id, 'ship_id');
    if (!shipId.ok) return sendValidationError(reply, shipId);

    const result = await removeFromFleet(currentPlayer.value, shipId.value);
    return sendServiceResult(reply, result, (): RemoveFromFleetResponse => ({
      message: 'Ship removed from fleet',
    }));
  });
}
