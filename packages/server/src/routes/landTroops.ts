import type { FastifyInstance } from 'fastify';
import { landTroops } from '../services/landTroops.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
  validatePositiveIntArray,
} from './helpers.js';

export async function landTroopsRoute(app: FastifyInstance) {
  app.post<{
    Body: {
      currentPlayer: number;
      ship_ids: number[];
      dest_planet_id: number;
      ignore_treaty?: boolean;
    };
  }>('/api/land_troops', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const destPlanetId = validatePositiveInt(body.value.dest_planet_id, 'dest_planet_id');
    if (!destPlanetId.ok) return sendValidationError(reply, destPlanetId);
    const shipIds = validatePositiveIntArray(
      body.value.ship_ids,
      'ship_ids',
      'ship_ids is required and must be non-empty'
    );
    if (!shipIds.ok) return sendValidationError(reply, shipIds);

    const result = await landTroops(
      currentPlayer.value,
      shipIds.value,
      destPlanetId.value,
      Boolean(body.value.ignore_treaty)
    );
    return sendServiceResult(reply, result, (data) => ({
      message: `Moved ${data.ship_ids.length} ship(s) to orbit planet ${destPlanetId.value}`,
      ship_ids: data.ship_ids,
    }));
  });
}
