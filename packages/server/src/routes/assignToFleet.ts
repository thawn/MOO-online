import type { FastifyInstance } from 'fastify';
import type { AssignToFleetRequest, AssignToFleetResponse } from '@mooo/shared';
import { assignToFleet } from '../services/fleet.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
  validatePositiveIntArray,
} from './helpers.js';

export async function assignToFleetRoute(app: FastifyInstance) {
  app.post<{ Body: AssignToFleetRequest }>('/api/assign_to_fleet', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const fleetId = validatePositiveInt(body.value.fleet_id, 'fleet_id');
    if (!fleetId.ok) return sendValidationError(reply, fleetId);
    const shipIds = validatePositiveIntArray(
      body.value.ship_ids,
      'ship_ids',
      'At least one ship_id is required'
    );
    if (!shipIds.ok) return sendValidationError(reply, shipIds);

    const result = await assignToFleet(currentPlayer.value, shipIds.value, fleetId.value);
    return sendServiceResult(reply, result, (): AssignToFleetResponse => ({
      message: 'Ships assigned to fleet',
      fleet_id: fleetId.value,
    }));
  });
}
