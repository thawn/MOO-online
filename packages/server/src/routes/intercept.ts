import type { FastifyInstance } from 'fastify';
import type { InterceptRequest, InterceptResponse } from '@mooo/shared';
import { interceptShip } from '../services/intercept.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function interceptRoute(app: FastifyInstance) {
  app.post<{ Body: InterceptRequest }>('/api/intercept', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const shipId = validatePositiveInt(
      body.value.ship_id,
      'ship_id',
      'ship_id and target_ship_id are required'
    );
    if (!shipId.ok) return sendValidationError(reply, shipId);
    const targetShipId = validatePositiveInt(
      body.value.target_ship_id,
      'target_ship_id',
      'ship_id and target_ship_id are required'
    );
    if (!targetShipId.ok) return sendValidationError(reply, targetShipId);

    const result = await interceptShip(
      currentPlayer.value,
      shipId.value,
      targetShipId.value,
      Boolean(body.value.ignore_treaty)
    );
    return sendServiceResult<{ battle: InterceptResponse['battle'] }>(reply, result, (data) => ({
      message: 'Interception resolved',
      battle: data.battle,
    }));
  });
}
