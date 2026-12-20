import type { FastifyInstance } from 'fastify';
import { transferAllTroops, transferTroops } from '../services/transferTroops.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
  validatePositiveIntArray,
} from './helpers.js';

export async function transferTroopsRoute(app: FastifyInstance) {
  app.post<{ Body: { currentPlayer: number; star_id: number } }>(
    '/api/transfer_all_troops',
    async (request, reply) => {
      const body = validateBody(request.body);
      if (!body.ok) return sendValidationError(reply, body);
      const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
      if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
      const starId = validatePositiveInt(body.value.star_id, 'star_id');
      if (!starId.ok) return sendValidationError(reply, starId);
      const result = await transferAllTroops(currentPlayer.value, starId.value);
      return sendServiceResult(reply, result, (data) => ({
        message: `Transferred ${data.troops_loaded} troop(s)`,
        ...data,
      }));
    }
  );

  app.post<{
    Body: {
      currentPlayer: number;
      target_ship_id: number;
      donor_ship_ids: number[];
    };
  }>('/api/transfer_troops', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const targetShipId = validatePositiveInt(body.value.target_ship_id, 'target_ship_id');
    if (!targetShipId.ok) return sendValidationError(reply, targetShipId);
    const donorIds = validatePositiveIntArray(
      body.value.donor_ship_ids,
      'donor_ship_ids',
      'donor_ship_ids is required and must be non-empty'
    );
    if (!donorIds.ok) return sendValidationError(reply, donorIds);

    const result = await transferTroops(currentPlayer.value, targetShipId.value, donorIds.value);
    return sendServiceResult(reply, result, (data) => ({
      message: `Transferred ${data.troops_loaded} troop(s) to ship ${data.target_ship_id}`,
      target_ship_id: data.target_ship_id,
      troops_loaded: data.troops_loaded,
      consumed_donor_ids: data.consumed_donor_ids,
    }));
  });
}
