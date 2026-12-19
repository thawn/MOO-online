import type { FastifyInstance } from 'fastify';
import type { MergeFleetsRequest, MergeFleetsResponse } from '@mooo/shared';
import { mergeFleets } from '../services/fleet.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function mergeFleetsRoute(app: FastifyInstance) {
  app.post<{ Body: MergeFleetsRequest }>('/api/merge_fleets', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const sourceFleetId = validatePositiveInt(body.value.source_fleet_id, 'source_fleet_id');
    if (!sourceFleetId.ok) return sendValidationError(reply, sourceFleetId);
    const targetFleetId = validatePositiveInt(body.value.target_fleet_id, 'target_fleet_id');
    if (!targetFleetId.ok) return sendValidationError(reply, targetFleetId);

    const result = await mergeFleets(currentPlayer.value, sourceFleetId.value, targetFleetId.value);
    return sendServiceResult(reply, result, (): MergeFleetsResponse => ({
      message: 'Fleets merged successfully',
    }));
  });
}
