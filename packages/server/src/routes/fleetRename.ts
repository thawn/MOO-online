import type { FastifyInstance } from 'fastify';
import type { FleetRenameRequest, FleetRenameResponse } from '@mooo/shared';
import { fleetRename } from '../services/fleet.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
  validateString,
} from './helpers.js';

export async function fleetRenameRoute(app: FastifyInstance) {
  app.post<{ Body: FleetRenameRequest }>('/api/fleet_rename', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const fleetId = validatePositiveInt(body.value.fleet_id, 'fleet_id');
    if (!fleetId.ok) return sendValidationError(reply, fleetId);
    const name = validateString(body.value.name, 'name');
    if (!name.ok) return sendValidationError(reply, name);

    const result = await fleetRename(currentPlayer.value, fleetId.value, name.value);
    return sendServiceResult(reply, result, (): FleetRenameResponse => ({
      message: 'Fleet renamed',
    }));
  });
}
