import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../connection.js';
import type { PlayerResearchAllocation as ResearchAlloc, TechCategory } from '@mooo/shared';
import { TECH_CATEGORIES, CATEGORY_CONFIG } from '@mooo/shared';

interface ResearchAllocRow {
  player_id: number;
  industry_pct: number;
  research_pct: number;
  defense_pct: number;
  planetology_pct: number;
  diplomacy_pct: number;
  current_industry_tech_id: number | null;
  current_research_tech_id: number | null;
  current_defense_tech_id: number | null;
  current_planetology_tech_id: number | null;
  current_diplomacy_tech_id: number | null;
}

function rowToAllocation(row: ResearchAllocRow): ResearchAlloc {
  return {
    industry: row.industry_pct,
    research: row.research_pct,
    defense: row.defense_pct,
    planetology: row.planetology_pct,
    diplomacy: row.diplomacy_pct,
  };
}

export const PlayerResearchAllocationRepo = {
  async getPlayerAllocation(playerId: number): Promise<ResearchAlloc> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT * FROM player_research_allocation WHERE player_id = ?',
      [playerId],
    );
    if (!rows[0]) {
      return { industry: 20, research: 20, defense: 20, planetology: 20, diplomacy: 20 };
    }
    return rowToAllocation(rows[0] as unknown as ResearchAllocRow);
  },

  async ensureExists(playerId: number): Promise<void> {
    await pool.execute(
      'INSERT IGNORE INTO player_research_allocation (player_id) VALUES (?)',
      [playerId],
    );
  },

  async updatePct(playerId: number, category: TechCategory, value: number): Promise<void> {
    const cfg = CATEGORY_CONFIG[category];
    if (!cfg) throw new Error(`Unknown research category: ${category}`);
    await pool.execute(
      `UPDATE player_research_allocation SET ${cfg.pctKey} = ? WHERE player_id = ?`,
      [value, playerId],
    );
  },

  async setCurrentTech(playerId: number, category: TechCategory, techId: number | null): Promise<void> {
    const cfg = CATEGORY_CONFIG[category];
    if (!cfg) throw new Error(`Unknown research category: ${category}`);
    await pool.execute(
      `UPDATE player_research_allocation SET ${cfg.currentKey} = ? WHERE player_id = ?`,
      [techId, playerId],
    );
  },

  async getCurrentTechIds(playerId: number): Promise<Record<string, number | null>> {
    await PlayerResearchAllocationRepo.ensureExists(playerId);
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT * FROM player_research_allocation WHERE player_id = ?',
      [playerId],
    );
    if (!rows[0]) {
      return { industry: null, research: null, defense: null, planetology: null, diplomacy: null };
    }
    const row = rows[0] as unknown as ResearchAllocRow;
    const result: Record<string, number | null> = {};
    for (const cat of TECH_CATEGORIES) {
      const cfg = CATEGORY_CONFIG[cat];
      result[cat] = row[cfg.currentKey] as number | null;
    }
    return result;
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM player_research_allocation');
  },
};
