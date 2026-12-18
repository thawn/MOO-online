import { PlanetsRepo } from '../../db/repositories/PlanetsRepo.js';
import { TechRepo } from '../../db/repositories/TechRepo.js';
import { PlayerResearchAllocationRepo } from '../../db/repositories/PlayerResearchAllocationRepo.js';
import { PlayerTechsRepo } from '../../db/repositories/PlayerTechsRepo.js';
import { pool } from '../../db/connection.js';
import {
  applyTurnForPlayer,
  calculateResearchOutput,
  computeTechBonuses,
  TECH_CATEGORIES,
  CATEGORY_CONFIG,
  processCategoryLevelCompletion,
} from '@mooo/shared';
import type { Player, CompletedTechInfo, TechCategory } from '@mooo/shared';
import type { SharedConfig, PlayerTechData } from './types.js';

/**
 * Apply planet turns for all players, including population growth, industry accumulation,
 * and research output. Persists updated planet states.
 */
export async function applyPlanetTurns(
  players: Player[],
  playerTechData: Map<number, PlayerTechData>,
  sharedConfig: SharedConfig,
  popFactorMap: Record<string, number>
): Promise<void> {
  for (const player of players) {
    const techBonuses = playerTechData.get(player.id)?.techBonuses ?? computeTechBonuses([]);

    const planets = await PlanetsRepo.getByOwner(player.id);
    const terraformingParams = {
      terraformLevel: player.terraform_level,
      populationFactors: popFactorMap,
      sizePopulation: 0,
      terraformProgress: 0,
      terraformCount: 0,
    };
    const { planets: updatedPlanets } = applyTurnForPlayer(
      planets,
      player,
      sharedConfig.planetSpecials,
      techBonuses,
      terraformingParams,
      sharedConfig.starsById,
      { skipTroopCap: true }
    );
    await PlanetsRepo.updateMany(updatedPlanets);
  }
}

/**
 * Process research output and tech completion for all players.
 * Returns completed tech info for the current human player.
 */
export async function processResearch(
  players: Player[],
  currentPlayer: number,
  playerTechData: Map<number, PlayerTechData>,
  sharedConfig: SharedConfig,
  planetSpecials: import('@mooo/shared').PlanetSpecialBonus[]
): Promise<CompletedTechInfo[]> {
  let playerCompletedTechs: CompletedTechInfo[] = [];

  for (const player of players) {
    const techBonuses = playerTechData.get(player.id)?.techBonuses ?? {};
    const planets = await PlanetsRepo.getByOwner(player.id);

    let productionResearch = 0;
    for (const p of planets) {
      productionResearch += calculateResearchOutput(p, player, planetSpecials, techBonuses);
    }

    if (productionResearch <= 0) continue;

    const researchBonus = techBonuses['research'] ?? 1;
    const effectiveResearch = productionResearch * researchBonus;

    await pool.execute('UPDATE players SET research_points = research_points + ? WHERE id = ?', [
      effectiveResearch,
      player.id,
    ]);

    await PlayerResearchAllocationRepo.ensureExists(player.id);
    const currentLevels = await PlayerResearchAllocationRepo.getCurrentTechLevels(player.id);
    const allocation = await PlayerResearchAllocationRepo.getPlayerAllocation(player.id);
    const progress = await PlayerResearchAllocationRepo.getPlayerProgress(player.id);
    const completedTechs: CompletedTechInfo[] = [];
    const cats: readonly TechCategory[] = TECH_CATEGORIES;

    for (const cat of cats) {
      const targetLevel = currentLevels[cat];
      if (!targetLevel) continue;

      const levelTechs = await TechRepo.getByCategoryAndLevel(cat, targetLevel);
      if (levelTechs.length === 0) continue;

      const levelCost = Math.min(...levelTechs.map((t) => t.cost));
      const catPct = allocation[cat];
      const sigmaFraction = player.research_chance ?? 0.1;
      const result = processCategoryLevelCompletion(
        levelTechs,
        targetLevel,
        levelCost,
        progress[cat],
        effectiveResearch,
        catPct,
        sigmaFraction
      );

      if (result.completed) {
        completedTechs.push({
          names: result.completedTechNames,
          level: targetLevel,
          category: cat,
          lucky: result.completionChance < 0.05,
        });

        if (result.setUpdates) {
          for (const [col, val] of Object.entries(result.setUpdates)) {
            await pool.execute(`UPDATE players SET ${col} = ? WHERE id = ?`, [
              val as string,
              player.id,
            ]);
          }
        }

        for (const append of result.appendUpdates) {
          await pool.execute(
            `UPDATE players SET ${append.column} = JSON_ARRAY_APPEND(${append.column}, '$', ?) WHERE id = ?`,
            [append.value, player.id]
          );
        }

        await PlayerTechsRepo.addTechsForLevel(player.id, levelTechs);

        const cfg = CATEGORY_CONFIG[cat];
        await pool.execute(
          `UPDATE player_research_allocation SET ${cfg.currentKey} = 0 WHERE player_id = ?`,
          [player.id]
        );

        // Auto-select next level if available
        const maxAvailable = await TechRepo.getMaxLevelsByCategory();
        const catMax = maxAvailable[cat] ?? 0;
        if (targetLevel < catMax) {
          await pool.execute(
            `UPDATE player_research_allocation SET ${cfg.currentKey} = ? WHERE player_id = ?`,
            [targetLevel + 1, player.id]
          );
        }
      }

      await PlayerResearchAllocationRepo.updateProgress(player.id, cat, result.progress);
    }

    if (player.id === currentPlayer) {
      playerCompletedTechs = completedTechs;
    }
  }

  return playerCompletedTechs;
}
