import type { FastifyInstance } from 'fastify';
import type { StoreResearchRequest, StoreResearchResponse } from '@mooo/shared';
import { storeResearch } from '../services/storeResearch.js';
import { buildGameStateResponse } from './gameStateHelper.js';

export async function storeResearchRoute(app: FastifyInstance) {
  app.post<{ Body: StoreResearchRequest }>('/api/store_research', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, category, tech_id, allocation, research_focus, locked_categories } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    const result = await storeResearch(currentPlayer, {
      allocation: allocation as Record<string, number> | undefined,
      researchFocus: research_focus,
      lockedCategories: locked_categories,
      category,
      techId: tech_id,
    });
    if (!result.ok) return reply.status(result.status).send({ message: result.message });

    const data = await buildGameStateResponse(currentPlayer);
    const response: StoreResearchResponse = {
      message: 'success',
      research: data.research,
    };
    return reply.send(response);
  });
}
