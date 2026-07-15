import type { RowDataPacket } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import { clampStanding } from '@mooo/shared';

export type DiplomaticState = 'peace' | 'alert' | 'war';

export interface DiplomaticStateRow {
  opponentId: number;
  state: DiplomaticState;
  stale: number;
  standing: number;
  techsShared: number[];
}

export const DiplomaticStatesRepo = {
  async get(playerId: number, opponentId: number): Promise<DiplomaticState> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT state FROM player_diplomatic_states WHERE player_id = ? AND opponent_id = ?',
      [playerId, opponentId]
    );
    if (rows.length === 0) return 'peace';
    return rows[0].state as DiplomaticState;
  },

  async getAllForPlayer(playerId: number): Promise<Map<number, DiplomaticState>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT opponent_id, state FROM player_diplomatic_states WHERE player_id = ?',
      [playerId]
    );
    return new Map(rows.map((r) => [r.opponent_id as number, r.state as DiplomaticState]));
  },

  async getAllWithStale(playerId: number): Promise<Map<number, DiplomaticStateRow>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT opponent_id, state, stale_turns, standing_score, techs_shared FROM player_diplomatic_states WHERE player_id = ?',
      [playerId]
    );
    return new Map(
      rows.map((r) => [
        r.opponent_id as number,
        {
          opponentId: r.opponent_id as number,
          state: r.state as DiplomaticState,
          stale: r.stale_turns as number,
          standing: r.standing_score as number,
          techsShared: JSON.parse(r.techs_shared as string),
        },
      ])
    );
  },

  async set(
    playerId: number,
    opponentId: number,
    state: DiplomaticState,
    lastCombatTurn: number,
    staleTurns: number
  ): Promise<void> {
    await pool.execute(
      "INSERT IGNORE INTO player_diplomatic_states (player_id, opponent_id, state, last_combat_turn, stale_turns, standing_score, techs_shared) VALUES (?, ?, ?, ?, ?, 0, '[]')",
      [playerId, opponentId, state, lastCombatTurn, staleTurns]
    );
    await pool.execute(
      'UPDATE player_diplomatic_states SET state = ?, last_combat_turn = ?, stale_turns = ? WHERE player_id = ? AND opponent_id = ?',
      [state, lastCombatTurn, staleTurns, playerId, opponentId]
    );
  },

  async incrementStale(playerId: number): Promise<void> {
    await pool.execute(
      'UPDATE player_diplomatic_states SET stale_turns = stale_turns + 1 WHERE player_id = ?',
      [playerId]
    );
  },

  async resetStale(playerId: number, opponentId: number, combatTurn: number): Promise<void> {
    await pool.execute(
      'INSERT IGNORE INTO player_diplomatic_states (player_id, opponent_id, last_combat_turn, stale_turns) VALUES (?, ?, ?, 0)',
      [playerId, opponentId, combatTurn]
    );
    await pool.execute(
      'UPDATE player_diplomatic_states SET last_combat_turn = ?, stale_turns = 0 WHERE player_id = ? AND opponent_id = ?',
      [combatTurn, playerId, opponentId]
    );
  },

  async createIfNotExists(
    playerId: number,
    opponentId: number,
    lastContactTurn: number
  ): Promise<void> {
    await pool.execute(
      "INSERT INTO player_diplomatic_states (player_id, opponent_id, state, last_combat_turn, stale_turns, standing_score, techs_shared) SELECT ?, ?, 'peace', ?, 0, 0, '[]' WHERE NOT EXISTS (SELECT 1 FROM player_diplomatic_states WHERE player_id = ? AND opponent_id = ?)",
      [playerId, opponentId, lastContactTurn, playerId, opponentId]
    );
  },

  async modifyStanding(playerId: number, opponentId: number, delta: number): Promise<number> {
    await pool.execute(
      "INSERT IGNORE INTO player_diplomatic_states (player_id, opponent_id, state, standing_score, techs_shared) VALUES (?, ?, ?, 0, '[]')",
      [playerId, opponentId, 'peace']
    );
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
    await pool.execute(
      "INSERT IGNORE INTO player_diplomatic_states (player_id, opponent_id, state, standing_score, techs_shared) VALUES (?, ?, ?, 0, '[]')",
      [playerId, opponentId, 'peace']
    );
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
