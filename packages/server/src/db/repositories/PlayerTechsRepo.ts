import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../connection.js';
import type { Tech } from '@mooo/shared';

export const PlayerTechsRepo = {
  async getPlayerTechs(playerId: number): Promise<number[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT tech_id FROM player_techs WHERE player_id = ?',
      [playerId]
    );
    return (rows as Array<{ tech_id: number }>).map((r) => r.tech_id);
  },

  async addTech(playerId: number, techId: number): Promise<void> {
    await pool.execute('INSERT IGNORE INTO player_techs (player_id, tech_id) VALUES (?, ?)', [
      playerId,
      techId,
    ]);
  },

  /** Add all tech IDs for a given category and level. */
  async addTechsForLevel(playerId: number, techs: Tech[]): Promise<void> {
    for (const tech of techs) {
      await pool.execute('INSERT IGNORE INTO player_techs (player_id, tech_id) VALUES (?, ?)', [
        playerId,
        tech.id,
      ]);
    }
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM player_techs');
  },
};
