import type { RowDataPacket } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import type { Tech, TechCategory } from '@mooo/shared';

function dedupeTechs(techs: Tech[]): Tech[] {
  const seen = new Set<string>();
  return techs.filter((t) => {
    const key = `${t.category}-${t.level}-${t.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const TechRepo = {
  async getAll(): Promise<Tech[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, description, category, level, cost, operation, target_table, target_column, target_value, effect FROM tech ORDER BY category, level, id',
    );
    const techs = rows as Tech[];
    return dedupeTechs(techs);
  },

  async getById(id: number): Promise<Tech | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, description, category, level, cost, operation, target_table, target_column, target_value, effect FROM tech WHERE id = ?',
      [id],
    );
    return rows[0] as Tech | null;
  },

  async getByCategoryAndLevel(category: TechCategory, level: number): Promise<Tech[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, description, category, level, cost, operation, target_table, target_column, target_value, effect FROM tech WHERE category = ? AND level = ? ORDER BY id',
      [category, level],
    );
    const techs = rows as Tech[];
    return dedupeTechs(techs);
  },

  async getMaxLevelsByCategory(): Promise<Record<string, number>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT category, MAX(level) as max_level FROM tech GROUP BY category',
    );
    const result: Record<string, number> = {};
    for (const row of rows as Array<{ category: string; max_level: number }>) {
      result[row.category] = row.max_level;
    }
    return result;
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM tech');
    await resetAutoIncrement('tech');
  },
};