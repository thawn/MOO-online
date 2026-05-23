import type { FastifyInstance } from 'fastify';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { arePrerequisitesMet, computeVisibleTechIds } from '@mooo/shared';
import type { StoreResearchRequest, StoreResearchResponse } from '@mooo/shared';
import type { TechCategory } from '@mooo/shared';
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

    // Update allocation percentages
    if (allocation && typeof allocation === 'object') {
      const categories = ['industry', 'research', 'defense', 'planetology', 'propulsion'];
      for (const cat of categories) {
        const val = allocation[cat];
        if (typeof val === 'number') {
          await PlayerResearchAllocationRepo.ensureExists(currentPlayer);
          await PlayerResearchAllocationRepo.updatePct(currentPlayer, cat as TechCategory, val);
        }
      }
    }

    // Update focus category
    if (research_focus && typeof research_focus === 'string') {
      await PlayerResearchAllocationRepo.ensureExists(currentPlayer);
      await PlayerResearchAllocationRepo.updateResearchFocus(currentPlayer, research_focus as TechCategory);
    }

    // Update locked categories
    if (locked_categories !== undefined && typeof locked_categories === 'string') {
      await PlayerResearchAllocationRepo.ensureExists(currentPlayer);
      await PlayerResearchAllocationRepo.updateLockedCategories(currentPlayer, locked_categories);
    }

    // Select/deselect current tech for a category
    if (category) {
      const cat = category as TechCategory;
      await PlayerResearchAllocationRepo.ensureExists(currentPlayer);

      if (tech_id === null) {
        await PlayerResearchAllocationRepo.setCurrentTech(currentPlayer, cat, null);
      } else if (typeof tech_id === 'number') {
        // Validate the tech
        const tech = await TechRepo.getById(tech_id);
        if (!tech) {
          return reply.status(400).send({ message: `Tech ${tech_id} not found` });
        }

        // Check already researched
        const researchedIds = await PlayerTechsRepo.getPlayerTechs(currentPlayer);
        if (researchedIds.includes(tech_id)) {
          return reply.status(400).send({ message: 'Tech already researched' });
        }

        // Check prerequisites
        const prereqMap = await TechRepo.getPrerequisites();
        if (!arePrerequisitesMet(tech_id, researchedIds, prereqMap)) {
          return reply.status(400).send({ message: 'Prerequisites not met' });
        }

        await PlayerResearchAllocationRepo.setCurrentTech(currentPlayer, cat, tech_id);
      }
    }

    const data = await buildGameStateResponse(currentPlayer);
    const response: StoreResearchResponse = {
      message: 'success',
      research: data.research,
    };
    return reply.send(response);
  });
}
