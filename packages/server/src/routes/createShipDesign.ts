import type { FastifyInstance } from 'fastify';
import type { CreateShipDesignRequest, CreateShipDesignResponse } from '@mooo/shared';
import { createShipDesign } from '../services/createShipDesign.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function createShipDesignRoute(app: FastifyInstance) {
  app.post<{ Body: CreateShipDesignRequest }>('/api/create_ship_design', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);

    const result = await createShipDesign(
      currentPlayer.value,
      String(body.value.name ?? ''),
      String(body.value.hull_size ?? ''),
      (body.value.components as string[]) ?? []
    );
    return sendServiceResult(reply, result, (data): CreateShipDesignResponse => ({
      message: 'Ship design created',
      design: data.design,
    }));
  });
}
