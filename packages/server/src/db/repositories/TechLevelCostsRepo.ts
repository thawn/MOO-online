import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../connection.js';
import type { TechLevelCostsRow } from '@mooo/shared';

export const TechLevelCostsRepo = {
  /** Get cost for a specific category + level combination. */
  async getCost(category: string, level: number): Promise<number | undefined> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT cost FROM tech_level_costs WHERE category = ? AND tech_level = ?',
      [category, level],
    );
    return (rows[0] as TechLevelCostsRow)?.cost;
  },

  /** Get all costs as a Map of "category:level" -> cost. */
  async getAllCosts(): Promise<Map<string, number>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT category, tech_level, cost FROM tech_level_costs',
    );
    const map = new Map<string, number>();
    for (const row of rows as TechLevelCostsRow[]) {
      map.set(`${row.category}:${row.tech_level}`, row.cost);
    }
    return map;
  },
};
