import type { RowDataPacket } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import { clampStanding } from '@mooo/shared';

export interface StandingEntry {
  opponentId: number;
  standing: number;
  techsShared: number[];
}

export const DiplomaticStatesRepo = {
  /**
   * Get all opponents the player has standing/tech records for.
   */
  async getAllEntries(playerId: number): Promise<Map<number, StandingEntry>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT opponent_id, standing_score, techs_shared FROM player_diplomatic_states WHERE player_id = ?',
      [playerId]
    );
    return new Map(
      rows.map((r) => [
        r.opponent_id as number,
        {
          opponentId: r.opponent_id as number,
          standing: Number(r.standing_score),
          techsShared: JSON.parse(r.techs_shared as string),
        },
      ])
    );
  },

  /**
   * Guarantee a row exists for this pair (lazy creation).
   */
  async ensureExists(playerId: number, opponentId: number): Promise<void> {
    await pool.execute(
      "INSERT IGNORE INTO player_diplomatic_states (player_id, opponent_id, standing_score, previous_standing_score, techs_shared) VALUES (?, ?, 0, 0, '[]')",
      [playerId, opponentId]
    );
  },

  async getStanding(playerId: number, opponentId: number): Promise<number> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT standing_score FROM player_diplomatic_states WHERE player_id = ? AND opponent_id = ?',
      [playerId, opponentId]
    );
    if (rows.length === 0) return 0;
    return Number(rows[0].standing_score);
  },

  /**
   * Get both current standing and previous standing for a specific pair.
   */
  async getStandingPair(
    playerId: number,
    opponentId: number
  ): Promise<{ standing: number; previousStanding: number }> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT standing_score, previous_standing_score FROM player_diplomatic_states WHERE player_id = ? AND opponent_id = ?',
      [playerId, opponentId]
    );
    if (rows.length === 0) return { standing: 0, previousStanding: 0 };
    return {
      standing: Number(rows[0].standing_score),
      previousStanding: Number(rows[0].previous_standing_score),
    };
  },

  /**
   * Snapshot current standing into previous_standing_score for all rows.
   * Called at the start of each turn so the AI can compute deltas.
   */
  async snapshotPreviousStanding(): Promise<void> {
    await pool.execute(
      'UPDATE player_diplomatic_states SET previous_standing_score = standing_score'
    );
  },

  /**
   * Modify standing by a delta (clamped -100..100). Creates row if missing.
   */
  async modifyStanding(playerId: number, opponentId: number, delta: number): Promise<number> {
    await this.ensureExists(playerId, opponentId);
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT standing_score FROM player_diplomatic_states WHERE player_id = ? AND opponent_id = ?',
      [playerId, opponentId]
    );
    const current = Number(rows[0]?.standing_score ?? 0);
    const clamped = clampStanding(current + delta);
    await pool.execute(
      'UPDATE player_diplomatic_states SET standing_score = ? WHERE player_id = ? AND opponent_id = ?',
      [clamped, playerId, opponentId]
    );
    return clamped;
  },

  async hasSharedTech(playerId: number, opponentId: number, techId: number): Promise<boolean> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT techs_shared FROM player_diplomatic_states WHERE (player_id = ? AND opponent_id = ?) OR (player_id = ? AND opponent_id = ?)',
      [playerId, opponentId, opponentId, playerId]
    );
    for (const row of rows) {
      const shared = JSON.parse(row.techs_shared as string) as number[];
      if (shared.includes(techId)) return true;
    }
    return false;
  },

  async markTechShared(playerId: number, opponentId: number, techId: number): Promise<void> {
    await this.ensureExists(playerId, opponentId);
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT techs_shared FROM player_diplomatic_states WHERE player_id = ? AND opponent_id = ?',
      [playerId, opponentId]
    );
    const current = JSON.parse(rows[0]?.techs_shared as string) as number[];
    if (!current.includes(techId)) {
      current.push(techId);
      await pool.execute(
        'UPDATE player_diplomatic_states SET techs_shared = ? WHERE player_id = ? AND opponent_id = ?',
        [JSON.stringify(current), playerId, opponentId]
      );
    }
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM player_diplomatic_states');
    await resetAutoIncrement('player_diplomatic_states');
  },

  async deleteForPlayer(playerId: number): Promise<void> {
    await pool.execute('DELETE FROM player_diplomatic_states WHERE player_id = ?', [playerId]);
  },
};
