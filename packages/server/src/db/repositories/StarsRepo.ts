import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import type { Star } from '@mooo/shared';

export const StarsRepo = {
  async getAll(): Promise<Star[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, type, name, x, y, system_focus, deployment_target_star_id FROM stars',
    );
    return rows as Star[];
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM stars');
    await resetAutoIncrement('stars');
  },

  async insertMany(
    stars: Omit<Star, 'id'>[],
  ): Promise<Star[]> {
    if (stars.length === 0) return [];
    const inserted: Star[] = [];
    // Insert one by one to get IDs back (could be batched with a single INSERT + last_insert_id trick)
    for (const star of stars) {
      const [result] = await pool.execute<ResultSetHeader>(
        'INSERT INTO stars (type, name, x, y) VALUES (?, ?, ?, ?)',
        [star.type, star.name, star.x, star.y],
      );
      inserted.push({ id: result.insertId, ...star, system_focus: null });
    }
    return inserted;
  },

  async updateColumn(id: number, col: string, value: string | number | null): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE stars SET \`${col}\` = ? WHERE id = ?`,
      [value, id],
    );
    return result.affectedRows;
  },
};
