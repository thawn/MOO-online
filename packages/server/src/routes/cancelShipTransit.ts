import type { FastifyInstance } from 'fastify';
import type { CancelShipTransitRequest, CancelShipTransitResponse } from '@mooo/shared';
import { cancelShipTransit } from '../services/fleet.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function cancelShipTransitRoute(app: FastifyInstance) {
  app.post<{ Body: CancelShipTransitRequest }>(
    '/api/cancel_ship_transit',
    async (request, reply) => {
      const body = validateBody(request.body);
      if (!body.ok) return sendValidationError(reply, body);
      const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
      if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
      const shipId = validatePositiveInt(body.value.ship_id, 'ship_id');
      if (!shipId.ok) return sendValidationError(reply, shipId);

      const result = await cancelShipTransit(currentPlayer.value, shipId.value);
      return sendServiceResult(reply, result, (): CancelShipTransitResponse => ({
        message: 'Ship transit cancelled',
      }));
    }
  );
}
