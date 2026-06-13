import { arePrerequisitesMet } from '@mooo/shared';
import type { TechCategory } from '@mooo/shared';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

export interface StoreResearchOptions {
  allocation?: Record<string, number>;
  researchFocus?: string;
  lockedCategories?: string;
  category?: string;
  techId?: number | null;
}

export async function storeResearch(
  playerId: number,
  options: StoreResearchOptions,
): Promise<ServiceResult> {
  const { allocation, researchFocus, lockedCategories, category, techId } = options;

  await PlayerResearchAllocationRepo.ensureExists(playerId);

  if (allocation && typeof allocation === 'object') {
    const categories = ['industry', 'research', 'defense', 'planetology', 'propulsion', 'ground'];
    for (const cat of categories) {
      const val = allocation[cat];
      if (typeof val === 'number') {
        await PlayerResearchAllocationRepo.updatePct(playerId, cat as TechCategory, val);
      }
    }
  }

  if (researchFocus && typeof researchFocus === 'string') {
    await PlayerResearchAllocationRepo.updateResearchFocus(playerId, researchFocus as TechCategory);
  }

  if (lockedCategories !== undefined && typeof lockedCategories === 'string') {
    await PlayerResearchAllocationRepo.updateLockedCategories(playerId, lockedCategories);
  }

  if (category) {
    const cat = category as TechCategory;
    if (techId === null) {
      await PlayerResearchAllocationRepo.setCurrentTech(playerId, cat, null);
    } else if (typeof techId === 'number') {
      const tech = await TechRepo.getById(techId);
      if (!tech) return fail(400, `Tech ${techId} not found`);

      const researchedIds = await PlayerTechsRepo.getPlayerTechs(playerId);
      if (researchedIds.includes(techId)) return fail(400, 'Tech already researched');

      const prereqMap = await TechRepo.getPrerequisites();
      if (!arePrerequisitesMet(techId, researchedIds, prereqMap))
        return fail(400, 'Prerequisites not met');

      await PlayerResearchAllocationRepo.setCurrentTech(playerId, cat, techId);
    }
  }

  return ok();
}
