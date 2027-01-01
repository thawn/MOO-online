import { TECH_CATEGORIES, type TechCategory, type Tech } from '@mooo/shared';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

export interface StoreResearchOptions {
  allocation?: Record<string, number>;
  researchFocus?: string;
  lockedCategories?: string;
  category?: string;
  level?: number | null;
}

export async function storeResearch(
  playerId: number,
  options: StoreResearchOptions
): Promise<ServiceResult> {
  const { allocation, researchFocus, lockedCategories, category, level } = options;

  let levelToSet: number | undefined;
  if (category) {
    const cat = category as TechCategory;
    if (level === null || level === 0) {
      levelToSet = 0;
    } else if (typeof level === 'number') {
      const [researchedTechIds, allTechs] = await Promise.all([
        PlayerTechsRepo.getPlayerTechs(playerId),
        TechRepo.getAll(),
      ]);

      // Compute max researched level for this category from player_techs
      const maxLevel = Math.max(
        0,
        ...allTechs
          .filter((t: Tech) => t.category === cat && researchedTechIds.includes(t.id))
          .map((t: Tech) => t.level)
      );

      const maxAvailable = await TechRepo.getMaxLevelsByCategory();
      const catMax = maxAvailable[cat] ?? 0;

      if (level > catMax) return fail(400, `Level ${level} does not exist for ${cat}`);
      if (maxLevel >= level) return fail(400, 'Level already researched');
      if (level !== maxLevel + 1) return fail(400, 'Prerequisites not met');

      const levelTechs = await TechRepo.getByCategoryAndLevel(cat, level);
      if (levelTechs.length === 0) return fail(400, 'No techs for this level');
      levelToSet = level;
    }
  }

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    await PlayerResearchAllocationRepo.ensureExists(playerId);

    if (allocation && typeof allocation === 'object') {
      for (const cat of TECH_CATEGORIES) {
        const val = allocation[cat];
        if (typeof val === 'number') {
          await PlayerResearchAllocationRepo.updatePct(playerId, cat as TechCategory, val);
        }
      }
    }

    if (researchFocus && typeof researchFocus === 'string') {
      await PlayerResearchAllocationRepo.updateResearchFocus(
        playerId,
        researchFocus as TechCategory
      );
    }

    if (lockedCategories !== undefined && typeof lockedCategories === 'string') {
      await PlayerResearchAllocationRepo.updateLockedCategories(playerId, lockedCategories);
    }

    if (levelToSet !== undefined && category) {
      await PlayerResearchAllocationRepo.setCurrentTechLevel(
        playerId,
        category as TechCategory,
        levelToSet
      );
    }
  });

  return ok();
}
