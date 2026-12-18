import type { FastifyInstance } from 'fastify';
import type { ScrapShipRequest, ScrapShipResponse } from '@mooo/shared';
import { scrapShip } from '../services/scrapShip.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function scrapShipRoute(app: FastifyInstance) {
  app.post<{ Body: ScrapShipRequest }>('/api/scrap_ship', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const shipId = validatePositiveInt(body.value.ship_id, 'ship_id');
    if (!shipId.ok) return sendValidationError(reply, shipId);

    const result = await scrapShip(currentPlayer.value, shipId.value);
    return sendServiceResult<{ creditRefund: number }>(
      reply,
      result,
      (data): ScrapShipResponse => ({
        message: `Ship scrapped${data.creditRefund > 0 ? `, refunded ${data.creditRefund.toFixed(2)} credits` : ''}`,
        creditRefund: data.creditRefund,
      })
    );
  });
}
