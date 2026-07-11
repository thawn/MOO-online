import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';

export type DiplomaticState = 'peace' | 'alert' | 'war';

interface DiplomaticStateRow {
  player_id: number;
  opponent_id: number;
  state: string;
  last_combat_turn: number;
  stale_turns: number;
}

export const DiplomaticStatesRepo = {
  /**
   * Get the diplomatic state for a player-opponent pair.
   * Returns 'peace' if no record exists.
   */
  async get(playerId: number, opponentId: number): Promise<DiplomaticState> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT state FROM player_diplomatic_states WHERE player_id = ? AND opponent_id = ?',
      [playerId, opponentId],
    );
    if (rows.length === 0) return 'peace';
    return rows[0].state as DiplomaticState;
  },

  /**
   * Get all diplomatic states for a player.
   */
  async getAllForPlayer(playerId: number): Promise<Map<number, DiplomaticState>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT opponent_id, state FROM player_diplomatic_states WHERE player_id = ?',
      [playerId],
    );
    return new Map(rows.map((r) => [r.opponent_id as number, r.state as DiplomaticState]));
  },

  /**
   * Get all diplomatic states for a player with stale counts.
   */
  async getAllWithStale(playerId: number): Promise<Map<number, { state: DiplomaticState; stale: number }>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT opponent_id, state, stale_turns FROM player_diplomatic_states WHERE player_id = ?',
      [playerId],
    );
    return new Map(rows.map((r) => [
      r.opponent_id as number,
      { state: r.state as DiplomaticState, stale: r.stale_turns as number },
    ]));
  },

  /**
   * Set the diplomatic state for a player-opponent pair, upserting if not exists.
   */
  async set(
    playerId: number,
    opponentId: number,
    state: DiplomaticState,
    lastCombatTurn: number,
    staleTurns: number,
  ): Promise<void> {
    await pool.execute(
      'INSERT IGNORE INTO player_diplomatic_states (player_id, opponent_id, state, last_combat_turn, stale_turns) VALUES (?, ?, ?, ?, ?)',
      [playerId, opponentId, state, lastCombatTurn, staleTurns],
    );
    await pool.execute(
      'UPDATE player_diplomatic_states SET state = ?, last_combat_turn = ?, stale_turns = ? WHERE player_id = ? AND opponent_id = ?',
      [state, lastCombatTurn, staleTurns, playerId, opponentId],
    );
  },

  /**
   * Increment stale_turns for all records of a player by 1.
   * Called each turn to track time since last combat.
   */
  async incrementStale(playerId: number): Promise<void> {
    await pool.execute(
      'UPDATE player_diplomatic_states SET stale_turns = stale_turns + 1 WHERE player_id = ?',
      [playerId],
    );
  },

  /**
   * Reset stale_turns and update last_combat_turn for a player-opponent pair.
   * Called when combat occurs.
   */
  async resetStale(playerId: number, opponentId: number, combatTurn: number): Promise<void> {
    await pool.execute(
      'INSERT IGNORE INTO player_diplomatic_states (player_id, opponent_id, last_combat_turn, stale_turns) VALUES (?, ?, ?, 0)',
      [playerId, opponentId, combatTurn],
    );
    await pool.execute(
      'UPDATE player_diplomatic_states SET last_combat_turn = ?, stale_turns = 0 WHERE player_id = ? AND opponent_id = ?',
      [combatTurn, playerId, opponentId],
    );
  },

/**
   * Upsert a peace state only if no record already exists for this pair.
   * Used for detection-based contact — never overwrites an existing war/alert
   * state from combat.
   */
  async createIfNotExists(playerId: number, opponentId: number, lastContactTurn: number): Promise<void> {
    await pool.execute(
      'INSERT INTO player_diplomatic_states (player_id, opponent_id, state, last_combat_turn, stale_turns) SELECT ?, ?, \'peace\', ?, 0 WHERE NOT EXISTS (SELECT 1 FROM player_diplomatic_states WHERE player_id = ? AND opponent_id = ?)',
      [playerId, opponentId, lastContactTurn, playerId, opponentId],
    );
  },

  /**
    * Delete all diplomatic state records.
    */
  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM player_diplomatic_states');
    await resetAutoIncrement('player_diplomatic_states');
  },

  /**
   * Delete records for a specific player.
   */
  async deleteForPlayer(playerId: number): Promise<void> {
    await pool.execute('DELETE FROM player_diplomatic_states WHERE player_id = ?', [playerId]);
  },
};
