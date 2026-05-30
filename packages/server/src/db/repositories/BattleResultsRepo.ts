import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';

interface BattleResultRow {
  id: number;
  turn_number: number;
  json_blob: string;
}

export const BattleResultsRepo = {
  async insert(turnNumber: number, jsonBlob: string): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      'INSERT INTO battle_results (turn_number, json_blob) VALUES (?, ?)',
      [turnNumber, jsonBlob],
    );
    return result.insertId;
  },

  async getByIds(ids: number[]): Promise<Map<number, string>> {
    if (ids.length === 0) return new Map();
    const placeholders = ids.map(() => '?').join(',');
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, json_blob FROM battle_results WHERE id IN (${placeholders})`,
      ids,
    );
    return new Map((rows as BattleResultRow[]).map((r) => [r.id, r.json_blob]));
  },

  async getAll(): Promise<BattleResultRow[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, turn_number, json_blob FROM battle_results ORDER BY id DESC',
    );
    return rows as BattleResultRow[];
  },

  async clearAll(): Promise<void> {
    await pool.execute('DELETE FROM battle_results');
  },

  async clearByTurn(turnNumber: number): Promise<void> {
    await pool.execute('DELETE FROM battle_results WHERE turn_number <= ?', [turnNumber]);
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM battle_results');
    await resetAutoIncrement('battle_results');
  },
};
