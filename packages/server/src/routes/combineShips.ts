import type { FastifyInstance } from 'fastify';
import type { CombineShipsRequest, CombineShipsResponse } from '@mooo/shared';
import { combineShips } from '../services/fleet.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
  validatePositiveIntArray,
} from './helpers.js';

export async function combineShipsRoute(app: FastifyInstance) {
  app.post<{ Body: CombineShipsRequest }>('/api/combine_ships', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const shipIds = validatePositiveIntArray(
      body.value.ship_ids,
      'ship_ids',
      'At least 2 ship_ids are required',
      2
    );
    if (!shipIds.ok) return sendValidationError(reply, shipIds);

    const result = await combineShips(currentPlayer.value, shipIds.value);
    return sendServiceResult<{ fleet_id: number }>(reply, result, (data): CombineShipsResponse => ({
      message: 'Ships combined into fleet',
      fleet_id: data.fleet_id,
    }));
  });
}
