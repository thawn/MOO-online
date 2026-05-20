import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';

export const ExploredStarsRepo = {
  /**
   * Record that a player has explored a set of stars.
   * Silently ignores duplicates (INSERT IGNORE / INSERT OR IGNORE).
   */
  async markExplored(player_id: number, star_ids: number[]): Promise<void> {
    if (star_ids.length === 0) return;
    for (const star_id of star_ids) {
      await pool.execute(
        'INSERT IGNORE INTO explored_stars (player_id, star_id) VALUES (?, ?)',
        [player_id, star_id],
      );
    }
  },

  /**
   * Return all star IDs that have ever been explored by the given player.
   */
  async getByPlayer(player_id: number): Promise<number[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT star_id FROM explored_stars WHERE player_id = ?',
      [player_id],
    );
    return rows.map((r) => r.star_id as number);
  },

  /**
   * Delete all explored star records.
   */
  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM explored_stars');
    await resetAutoIncrement('explored_stars');
  },
};
