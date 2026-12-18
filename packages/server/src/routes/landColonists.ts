import type { FastifyInstance } from 'fastify';
import type { LandColonistsRequest, LandColonistsResponse } from '@mooo/shared';
import { landColonists } from '../services/landColonists.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
  validatePositiveIntArray,
} from './helpers.js';

export async function landColonistsRoute(app: FastifyInstance) {
  app.post<{ Body: LandColonistsRequest }>('/api/land_colonists', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const planetId = validatePositiveInt(body.value.planet_id, 'planet_id');
    if (!planetId.ok) return sendValidationError(reply, planetId);
    const shipIds = validatePositiveIntArray(
      body.value.ship_ids,
      'ship_ids',
      'ship_ids must be a non-empty array of positive integers'
    );
    if (!shipIds.ok) return sendValidationError(reply, shipIds);

    const result = await landColonists(currentPlayer.value, planetId.value, shipIds.value);
    return sendServiceResult(reply, result, (data): LandColonistsResponse => ({
      message: 'Colonists landed successfully',
      pop_added: data.pop_added,
    }));
  });
}
