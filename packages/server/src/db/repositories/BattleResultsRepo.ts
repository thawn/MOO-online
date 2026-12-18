import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';

interface BattleResultRow {
  id: number;
  turn_number: number;
  owner_id: number;
  json_blob: string;
}

export const BattleResultsRepo = {
  /** Insert one battle row for a specific player (call once per involved player). */
  async insert(turnNumber: number, ownerId: number, jsonBlob: string): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      'INSERT INTO battle_results (turn_number, owner_id, json_blob) VALUES (?, ?, ?)',
      [turnNumber, ownerId, jsonBlob]
    );
    return result.insertId;
  },

  async getByIds(ids: number[]): Promise<Map<number, string>> {
    if (ids.length === 0) return new Map();
    const placeholders = ids.map(() => '?').join(',');
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, json_blob FROM battle_results WHERE id IN (${placeholders})`,
      ids
    );
    return new Map((rows as BattleResultRow[]).map((r) => [r.id, r.json_blob]));
  },

  async getAll(): Promise<BattleResultRow[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, turn_number, owner_id, json_blob FROM battle_results ORDER BY id DESC'
    );
    return rows as BattleResultRow[];
  },

  async getForPlayer(playerId: number): Promise<BattleResultRow[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, turn_number, owner_id, json_blob FROM battle_results WHERE owner_id = ? ORDER BY id DESC',
      [playerId]
    );
    return rows as BattleResultRow[];
  },

  async clearAll(): Promise<void> {
    await pool.execute('DELETE FROM battle_results');
  },

  async clearForPlayer(playerId: number): Promise<void> {
    await pool.execute('DELETE FROM battle_results WHERE owner_id = ?', [playerId]);
  },

  async deleteByIdForOwner(id: number, ownerId: number): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      'DELETE FROM battle_results WHERE id = ? AND owner_id = ?',
      [id, ownerId]
    );
    return result.affectedRows;
  },

  async clearByTurn(turnNumber: number): Promise<void> {
    await pool.execute('DELETE FROM battle_results WHERE turn_number <= ?', [turnNumber]);
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM battle_results');
    await resetAutoIncrement('battle_results');
  },
};
