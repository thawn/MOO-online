import type { RowDataPacket } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import type { Tech } from '@mooo/shared';

export const TechRepo = {
  async getAll(): Promise<Tech[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, description, category, level, cost, operation, target_table, target_column, target_value, effect FROM tech ORDER BY category, level, id',
    );
    return rows as Tech[];
  },

  async getById(id: number): Promise<Tech | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, description, category, level, cost, operation, target_table, target_column, target_value, effect FROM tech WHERE id = ?',
      [id],
    );
    return rows[0] as Tech | null;
  },

  async getPrerequisites(): Promise<Record<number, number[]>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT tech_id, prerequisite_id FROM tech_prerequisites',
    );
    const prereqs: Record<number, number[]> = {};
    for (const row of rows as Array<{ tech_id: number; prerequisite_id: number }>) {
      if (!prereqs[row.tech_id]) prereqs[row.tech_id] = [];
      prereqs[row.tech_id].push(row.prerequisite_id);
    }
    return prereqs;
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM tech_prerequisites');
    await pool.execute('DELETE FROM tech');
    await resetAutoIncrement('tech');
  },
};
