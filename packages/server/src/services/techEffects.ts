import { TECH_CATEGORIES, type Tech, type TechCategory } from '@mooo/shared';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';

const PLAYER_TECH_TARGET_COLUMNS = new Set([
  'additional_pop_cost',
  'can_intercept',
  'can_redirect_ships',
  'colonizable_env',
  'colony_multiplier',
  'credits_per_gdp',
  'deep_warp_bubble',
  'defense_cost',
  'detection_range',
  'diplomacy_enabled',
  'ftl_speed',
  'gdp',
  'governors_enabled',
  'industry_cost',
  'industry_per_capita',
  'joint_research_factor',
  'max_ship_range',
  'pop_growth',
  'research_per_capita',
  'research',
  'ship_detection_range',
  'terraform_level',
  'trade_revenue_factor',
  'treaty_threshold_factor',
  'troop_attack',
  'warp_field_disruptor',
  'waste_cost',
  'waste',
]);

function isValidPlayerTechTarget(tech: Tech): tech is Tech & {
  target_table: 'players';
  target_column: string;
} {
  return (
    tech.target_table === 'players' &&
    !!tech.target_column &&
    PLAYER_TECH_TARGET_COLUMNS.has(tech.target_column)
  );
}

async function applyPlayerTechEffect(playerId: number, tech: Tech): Promise<void> {
  if (!isValidPlayerTechTarget(tech) || !tech.target_value) return;
  if (tech.operation === 'set') {
    await pool.execute(`UPDATE players SET ${tech.target_column} = ? WHERE id = ?`, [
      tech.target_value,
      playerId,
    ]);
  } else if (tech.operation === 'append') {
    await pool.execute(
      `UPDATE players SET ${tech.target_column} = JSON_ARRAY_APPEND(${tech.target_column}, '$', ?) WHERE id = ?`,
      [tech.target_value, playerId]
    );
  }
  // `multiply` effects are intentionally not persisted. They are derived from
  // the player's acquired techs through computeTechBonuses() so projections,
  // combat, and UI all apply the factor exactly once.
}

/**
 * Grant one or more technologies to a player through the single acquisition
 * path: record each tech once, then apply its non-derived (set/append) effects
 * once. Multiply effects are derived from player_techs via computeTechBonuses.
 */
export async function grantTechsToPlayer(playerId: number, techs: Tech[]): Promise<void> {
  const owned = new Set(await PlayerTechsRepo.getPlayerTechs(playerId));
  for (const tech of techs) {
    if (owned.has(tech.id)) continue;
    await PlayerTechsRepo.addTech(playerId, tech.id);
    await applyPlayerTechEffect(playerId, tech);
    owned.add(tech.id);
  }
}

export async function grantTechToPlayer(playerId: number, tech: Tech): Promise<void> {
  await grantTechsToPlayer(playerId, [tech]);
}

export async function grantTechsToPlayers(grantTechs: Record<string, string[]>): Promise<void> {
  const techs = await TechRepo.getAll();
  const techMapByName = new Map(techs.map((t) => [t.name, t]));

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    for (const [pidStr, techNames] of Object.entries(grantTechs)) {
      const pid = Number(pidStr);
      if (!Number.isInteger(pid) || !Array.isArray(techNames)) continue;
      const matched = techNames
        .map((techName) => techMapByName.get(techName))
        .filter((tech): tech is Tech => !!tech);
      await grantTechsToPlayer(pid, matched);
    }
  });
}

export async function grantTechsThroughLevel(
  playerId: number,
  maxLevel: number,
  categories: readonly TechCategory[] = TECH_CATEGORIES as readonly TechCategory[]
): Promise<void> {
  await PlayerResearchAllocationRepo.ensureExists(playerId);
  const [allTechs, maxLevels] = await Promise.all([
    TechRepo.getAll(),
    TechRepo.getMaxLevelsByCategory(),
  ]);

  for (let level = 1; level <= maxLevel; level++) {
    for (const category of categories) {
      const levelTechs = allTechs.filter(
        (tech) => tech.category === category && tech.level === level
      );
      if (levelTechs.length === 0) continue;
      await grantTechsToPlayer(playerId, levelTechs);
    }
  }

  for (const category of categories) {
    await PlayerResearchAllocationRepo.updateProgress(playerId, category, 0);
    const categoryMax = maxLevels[category] ?? 0;
    const nextLevel = maxLevel < categoryMax ? maxLevel + 1 : 0;
    await PlayerResearchAllocationRepo.setCurrentTechLevel(playerId, category, nextLevel);
  }
}
