import type { FastifyInstance } from 'fastify';
import type { StoreResearchRequest, StoreResearchResponse } from '@mooo/shared';
import { storeResearch } from '../services/storeResearch.js';
import { buildResearchResponse } from '../services/gameState.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function storeResearchRoute(app: FastifyInstance) {
  app.post<{ Body: StoreResearchRequest }>('/api/store_research', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);

    const result = await storeResearch(currentPlayer.value, {
      allocation: body.value.allocation as Record<string, number> | undefined,
      researchFocus: body.value.research_focus as string | undefined,
      lockedCategories: body.value.locked_categories as string | undefined,
      category: body.value.category as string | undefined,
      level: body.value.level as number | null | undefined,
    });
    if (!result.ok) return sendServiceResult(reply, result);
    const research = await buildResearchResponse(currentPlayer.value);
    return reply.send({ message: 'success', research } satisfies StoreResearchResponse);
  });
}
