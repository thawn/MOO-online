import type { RowDataPacket } from 'mysql2/promise';
import type { AiDiplomaticPosture } from '@mooo/ai';
import { pool } from '../connection.js';

export interface AiDiplomaticIntentRecord {
  playerId: number;
  opponentId: number;
  posture: AiDiplomaticPosture;
  pendingPosture?: AiDiplomaticPosture;
  pendingPostureTurns: number;
  postureChangedTurn: number;
}

const POSTURES = new Set<AiDiplomaticPosture>([
  'neutral',
  'friendly',
  'hostile',
  'war',
  'seeking_peace',
]);

function parsePosture(value: unknown): AiDiplomaticPosture {
  return POSTURES.has(value as AiDiplomaticPosture) ? (value as AiDiplomaticPosture) : 'neutral';
}

function parseRow(row: RowDataPacket): AiDiplomaticIntentRecord {
  return {
    playerId: row.player_id as number,
    opponentId: row.opponent_id as number,
    posture: parsePosture(row.posture),
    pendingPosture: row.pending_posture ? parsePosture(row.pending_posture) : undefined,
    pendingPostureTurns: Number(row.pending_posture_turns ?? 0),
    postureChangedTurn: Number(row.posture_changed_turn ?? 0),
  };
}

export const AiDiplomaticIntentsRepo = {
  async getForPlayer(playerId: number): Promise<Map<number, AiDiplomaticIntentRecord>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT player_id, opponent_id, posture, pending_posture, pending_posture_turns, posture_changed_turn FROM ai_diplomatic_intents WHERE player_id = ?',
      [playerId]
    );
    return new Map(
      rows.map((row) => {
        const record = parseRow(row);
        return [record.opponentId, record];
      })
    );
  },

  async upsert(record: AiDiplomaticIntentRecord): Promise<void> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT player_id FROM ai_diplomatic_intents WHERE player_id = ? AND opponent_id = ?',
      [record.playerId, record.opponentId]
    );
    if (rows.length > 0) {
      await pool.execute(
        `UPDATE ai_diplomatic_intents
         SET posture = ?, pending_posture = ?, pending_posture_turns = ?, posture_changed_turn = ?
         WHERE player_id = ? AND opponent_id = ?`,
        [
          record.posture,
          record.pendingPosture ?? null,
          record.pendingPostureTurns,
          record.postureChangedTurn,
          record.playerId,
          record.opponentId,
        ]
      );
      return;
    }
    await pool.execute(
      `INSERT INTO ai_diplomatic_intents
        (player_id, opponent_id, posture, pending_posture, pending_posture_turns, posture_changed_turn)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        record.playerId,
        record.opponentId,
        record.posture,
        record.pendingPosture ?? null,
        record.pendingPostureTurns,
        record.postureChangedTurn,
      ]
    );
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM ai_diplomatic_intents');
  },
};
