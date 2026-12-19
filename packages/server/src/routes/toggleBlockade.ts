import type { FastifyInstance } from 'fastify';
import type { ToggleBlockadeRequest, ToggleBlockadeResponse } from '@mooo/shared';
import { toggleBlockade } from '../services/blockade.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validateBoolean,
  validatePositiveInt,
} from './helpers.js';

export async function toggleBlockadeRoute(app: FastifyInstance) {
  app.post<{ Body: ToggleBlockadeRequest }>('/api/toggle_blockade', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const starId = validatePositiveInt(body.value.star_id, 'star_id');
    if (!starId.ok) return sendValidationError(reply, starId);
    const active = validateBoolean(body.value.active, 'active');
    if (!active.ok) return sendValidationError(reply, active);

    const result = await toggleBlockade(currentPlayer.value, starId.value, active.value);
    return sendServiceResult<{ shipsUpdated: number }>(
      reply,
      result,
      (data): ToggleBlockadeResponse => ({
        message: `Blockade ${active.value ? 'activated' : 'deactivated'} at star ${starId.value}`,
        ships_updated: data.shipsUpdated,
      })
    );
  });
}
