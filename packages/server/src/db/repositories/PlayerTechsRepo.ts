import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../connection.js';

export const PlayerTechsRepo = {
  async getPlayerTechs(playerId: number): Promise<number[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT tech_id FROM player_techs WHERE player_id = ?',
      [playerId],
    );
    return (rows as Array<{ tech_id: number }>).map((r) => r.tech_id);
  },

  async addTech(playerId: number, techId: number): Promise<void> {
    await pool.execute(
      'INSERT IGNORE INTO player_techs (player_id, tech_id) VALUES (?, ?)',
      [playerId, techId],
    );
  },

  async deletePlayerTechs(playerId: number): Promise<void> {
    await pool.execute('DELETE FROM player_techs WHERE player_id = ?', [playerId]);
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM player_techs');
  },
};
