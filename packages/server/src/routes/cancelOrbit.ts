import type { FastifyInstance } from 'fastify';
import type { CancelOrbitRequest, CancelOrbitResponse } from '@mooo/shared';
import { cancelOrbit } from '../services/fleet.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function cancelOrbitRoute(app: FastifyInstance) {
  app.post<{ Body: CancelOrbitRequest }>('/api/cancel_orbit', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const shipId = validatePositiveInt(body.value.ship_id, 'ship_id');
    if (!shipId.ok) return sendValidationError(reply, shipId);

    const result = await cancelOrbit(currentPlayer.value, shipId.value);
    return sendServiceResult(reply, result, (): CancelOrbitResponse => ({
      message: 'Ship recalled from orbit',
    }));
  });
}
