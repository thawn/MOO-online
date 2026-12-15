import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../connection.js';
import type {
  PlayerResearchAllocation as ResearchAlloc,
  PlayerResearchProgress,
  PlayerCurrentTechLevels,
  TechCategory,
} from '@mooo/shared';
import { CATEGORY_CONFIG } from '@mooo/shared';

interface ResearchAllocRow {
  player_id: number;
  industry_pct: number;
  research_pct: number;
  defense_pct: number;
  planetology_pct: number;
  propulsion_pct: number;
  current_industry_tech_level: number;
  current_research_tech_level: number;
  current_defense_tech_level: number;
  current_planetology_tech_level: number;
  current_propulsion_tech_level: number;
  industry_progress: number;
  research_progress: number;
  defense_progress: number;
  planetology_progress: number;
  propulsion_progress: number;
  research_focus: string;
  locked_categories: string;
}

function rowToAllocation(row: ResearchAllocRow): ResearchAlloc {
  return {
    industry: row.industry_pct,
    research: row.research_pct,
    defense: row.defense_pct,
    planetology: row.planetology_pct,
    propulsion: row.propulsion_pct,
    focus: row.research_focus as TechCategory,
    lockedCategories: row.locked_categories ?? '',
  };
}

function rowToProgress(row: ResearchAllocRow): PlayerResearchProgress {
  return {
    industry: row.industry_progress ?? 0,
    research: row.research_progress ?? 0,
    defense: row.defense_progress ?? 0,
    planetology: row.planetology_progress ?? 0,
    propulsion: row.propulsion_progress ?? 0,
  };
}

export const PlayerResearchAllocationRepo = {
  async getPlayerAllocation(playerId: number): Promise<ResearchAlloc> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT * FROM player_research_allocation WHERE player_id = ?',
      [playerId]
    );
    if (!rows[0]) {
      return {
        industry: 20,
        research: 20,
        defense: 20,
        planetology: 20,
        propulsion: 20,
        focus: 'industry' as TechCategory,
        lockedCategories: '',
      };
    }
    return rowToAllocation(rows[0] as unknown as ResearchAllocRow);
  },

  async getPlayerProgress(playerId: number): Promise<PlayerResearchProgress> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT * FROM player_research_allocation WHERE player_id = ?',
      [playerId]
    );
    if (!rows[0]) {
      return { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 };
    }
    return rowToProgress(rows[0] as unknown as ResearchAllocRow);
  },

  async ensureExists(playerId: number): Promise<void> {
    await pool.execute('INSERT IGNORE INTO player_research_allocation (player_id) VALUES (?)', [
      playerId,
    ]);
  },

  async updatePct(playerId: number, category: TechCategory, value: number): Promise<void> {
    const cfg = CATEGORY_CONFIG[category];
    if (!cfg) throw new Error(`Unknown research category: ${category}`);
    await pool.execute(
      `UPDATE player_research_allocation SET ${cfg.pctKey} = ? WHERE player_id = ?`,
      [value, playerId]
    );
  },

  /** Set the target research level for a category. 0 = deselect. */
  async setCurrentTechLevel(
    playerId: number,
    category: TechCategory,
    level: number
  ): Promise<void> {
    const cfg = CATEGORY_CONFIG[category];
    if (!cfg) throw new Error(`Unknown research category: ${category}`);
    await pool.execute(
      `UPDATE player_research_allocation SET ${cfg.currentKey} = ? WHERE player_id = ?`,
      [level, playerId]
    );
  },

  async getCurrentTechLevels(playerId: number): Promise<PlayerCurrentTechLevels> {
    await PlayerResearchAllocationRepo.ensureExists(playerId);
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT * FROM player_research_allocation WHERE player_id = ?',
      [playerId]
    );
    if (!rows[0]) {
      return { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 };
    }
    const row = rows[0] as unknown as ResearchAllocRow;
    return {
      industry: row.current_industry_tech_level,
      research: row.current_research_tech_level,
      defense: row.current_defense_tech_level,
      planetology: row.current_planetology_tech_level,
      propulsion: row.current_propulsion_tech_level,
    };
  },

  async updateProgress(playerId: number, category: TechCategory, value: number): Promise<void> {
    const cfg = CATEGORY_CONFIG[category];
    if (!cfg) throw new Error(`Unknown research category: ${category}`);
    await pool.execute(
      `UPDATE player_research_allocation SET ${cfg.progressKey} = ? WHERE player_id = ?`,
      [value, playerId]
    );
  },

  async updateResearchFocus(playerId: number, focus: TechCategory): Promise<void> {
    await pool.execute(
      'UPDATE player_research_allocation SET research_focus = ? WHERE player_id = ?',
      [focus, playerId]
    );
  },

  async updateLockedCategories(playerId: number, locked: string): Promise<void> {
    await pool.execute(
      'UPDATE player_research_allocation SET locked_categories = ? WHERE player_id = ?',
      [locked, playerId]
    );
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM player_research_allocation');
  },
};
