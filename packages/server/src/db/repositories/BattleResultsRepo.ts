import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import type { BattleResultsRow } from '@mooo/shared';
import { pool } from '../connection.js';

export const BattleResultsRepo = {
  /** Insert one battle row for a specific player (call once per involved player). */
  async insert(turnNumber: number, ownerId: number, jsonBlob: string): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      'INSERT INTO battle_results (turn_number, owner_id, json_blob) VALUES (?, ?, ?)',
      [turnNumber, ownerId, jsonBlob]
    );
    return result.insertId;
  },

  async getAll(): Promise<BattleResultsRow[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, turn_number, owner_id, json_blob FROM battle_results ORDER BY id DESC'
    );
    return rows as unknown as BattleResultsRow[];
  },

  async getForPlayer(playerId: number): Promise<BattleResultsRow[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, turn_number, owner_id, json_blob FROM battle_results WHERE owner_id = ? ORDER BY id DESC',
      [playerId]
    );
    return rows as unknown as BattleResultsRow[];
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
};
