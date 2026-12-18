import type { FastifyInstance } from 'fastify';
import type { DisbandFleetRequest, DisbandFleetResponse } from '@mooo/shared';
import { disbandFleet } from '../services/fleet.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function disbandFleetRoute(app: FastifyInstance) {
  app.post<{ Body: DisbandFleetRequest }>('/api/disband_fleet', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const fleetId = validatePositiveInt(body.value.fleet_id, 'fleet_id');
    if (!fleetId.ok) return sendValidationError(reply, fleetId);

    const result = await disbandFleet(currentPlayer.value, fleetId.value);
    return sendServiceResult(reply, result, (): DisbandFleetResponse => ({
      message: 'Fleet disbanded',
    }));
  });
}
