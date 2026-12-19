import type { FastifyInstance } from 'fastify';
import type { DeleteShipDesignRequest, DeleteShipDesignResponse } from '@mooo/shared';
import { deleteShipDesign } from '../services/createShipDesign.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function deleteShipDesignRoute(app: FastifyInstance) {
  app.post<{ Body: DeleteShipDesignRequest }>('/api/delete_ship_design', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const designId = validatePositiveInt(body.value.design_id, 'design_id');
    if (!designId.ok) return sendValidationError(reply, designId);

    const result = await deleteShipDesign(currentPlayer.value, designId.value);
    return sendServiceResult(reply, result, (): DeleteShipDesignResponse => ({
      message: 'Ship design deleted',
      design_id: designId.value,
    }));
  });
}
