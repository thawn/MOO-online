import type { RowDataPacket } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import { clampStanding, stateFromStanding } from '@mooo/shared';

export type DiplomaticState = 'peace' | 'alert' | 'war';

export interface StandingEntry {
  opponentId: number;
  standing: number;
  techsShared: number[];
}

export const DiplomaticStatesRepo = {
  /**
   * Derive diplomatic state from standing.
   * Deprecated: callers should use TreatiesRepo + stateFromStanding instead.
   */
  async getState(playerId: number, opponentId: number): Promise<DiplomaticState> {
    const standing = await this.getStanding(playerId, opponentId);
    return stateFromStanding(standing);
  },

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
          standing: r.standing_score as number,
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
      "INSERT IGNORE INTO player_diplomatic_states (player_id, opponent_id, standing_score, techs_shared) VALUES (?, ?, 0, '[]')",
      [playerId, opponentId]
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
    const current = rows[0]?.standing_score as number;
    const clamped = clampStanding(current + delta);
    await pool.execute(
      'UPDATE player_diplomatic_states SET standing_score = ? WHERE player_id = ? AND opponent_id = ?',
      [clamped, playerId, opponentId]
    );
    return clamped;
  },

  async getStanding(playerId: number, opponentId: number): Promise<number> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT standing_score FROM player_diplomatic_states WHERE player_id = ? AND opponent_id = ?',
      [playerId, opponentId]
    );
    if (rows.length === 0) return 0;
    return rows[0].standing_score as number;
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
