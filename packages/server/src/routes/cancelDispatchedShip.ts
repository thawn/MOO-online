import type { FastifyInstance } from 'fastify';
import type { CancelDispatchedShipRequest, CancelDispatchedShipResponse } from '@mooo/shared';
import { cancelDispatchedShip } from '../services/fleet.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function cancelDispatchedShipRoute(app: FastifyInstance) {
  app.post<{ Body: CancelDispatchedShipRequest }>(
    '/api/cancel_dispatched_ship',
    async (request, reply) => {
      const body = validateBody(request.body);
      if (!body.ok) return sendValidationError(reply, body);
      const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
      if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
      const shipId = validatePositiveInt(body.value.ship_id, 'ship_id');
      if (!shipId.ok) return sendValidationError(reply, shipId);

      const result = await cancelDispatchedShip(currentPlayer.value, shipId.value);
      return sendServiceResult(reply, result, (): CancelDispatchedShipResponse => ({
        message: 'Ship dispatch cancelled',
      }));
    }
  );
}
