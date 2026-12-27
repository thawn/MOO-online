import { TECH_CATEGORIES, type Tech, type TechCategory } from '@mooo/shared';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { pool } from '../db/connection.js';
import {
  getActiveTransactionConnection,
  withTransaction,
  type PoolWithTransactions,
} from '../db/transaction.js';

export async function grantTechsToPlayers(grantTechs: Record<string, string[]>): Promise<void> {
  const techs = await TechRepo.getAll();
  const techMapByName = new Map(techs.map((t) => [t.name, t]));

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    for (const [pidStr, techNames] of Object.entries(grantTechs)) {
      const pid = Number(pidStr);
      if (!Number.isInteger(pid) || !Array.isArray(techNames)) continue;
      for (const techName of techNames) {
        const tech = techMapByName.get(techName);
        if (!tech) continue;
        await PlayerTechsRepo.addTech(pid, tech.id);
        await applyTechToPlayer(pid, tech);
      }
    }
  });
}

async function applyCompletedTechEffects(playerId: number, techs: Tech[]): Promise<void> {
  for (const tech of techs) {
    if (
      tech.operation === 'set' &&
      tech.target_table === 'players' &&
      tech.target_column &&
      tech.target_value
    ) {
      await pool.execute(`UPDATE players SET ${tech.target_column} = ? WHERE id = ?`, [
        tech.target_value,
        playerId,
      ]);
    } else if (
      tech.operation === 'append' &&
      tech.target_table === 'players' &&
      tech.target_column &&
      tech.target_value
    ) {
      await pool.execute(
        `UPDATE players SET ${tech.target_column} = JSON_ARRAY_APPEND(${tech.target_column}, '$', ?) WHERE id = ?`,
        [tech.target_value, playerId]
      );
    }
  }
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
      await applyCompletedTechEffects(playerId, levelTechs);
      await PlayerTechsRepo.addTechsForLevel(playerId, levelTechs);
    }
  }

  for (const category of categories) {
    await PlayerResearchAllocationRepo.updateProgress(playerId, category, 0);
    const categoryMax = maxLevels[category] ?? 0;
    const nextLevel = maxLevel < categoryMax ? maxLevel + 1 : 0;
    await PlayerResearchAllocationRepo.setCurrentTechLevel(playerId, category, nextLevel);
  }
}

export async function applyTechToPlayer(pid: number, tech: Tech): Promise<void> {
  const db = getActiveTransactionConnection() ?? pool;
  if (tech.operation === 'set' && tech.target_table === 'players' && tech.target_column) {
    await db.execute(`UPDATE players SET ${tech.target_column} = ? WHERE id = ?`, [
      tech.target_value,
      pid,
    ]);
  }
  if (tech.operation === 'append' && tech.target_table === 'players' && tech.target_column) {
    await db.execute(
      `UPDATE players SET ${tech.target_column} = JSON_ARRAY_APPEND(${tech.target_column}, '$', ?) WHERE id = ?`,
      [tech.target_value, pid]
    );
  }
  if (
    tech.operation === 'multiply' &&
    tech.target_table === 'players' &&
    tech.target_column &&
    tech.target_value
  ) {
    const factor = parseFloat(tech.target_value);
    const [rows] = await db.execute(
      `SELECT ${tech.target_column} as val FROM players WHERE id = ?`,
      [pid]
    );
    const base = (rows as Array<{ val: number }>)[0]?.val ?? 1;
    await db.execute(`UPDATE players SET ${tech.target_column} = ? WHERE id = ?`, [
      base * factor,
      pid,
    ]);
  }
}
