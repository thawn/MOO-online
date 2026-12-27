import type { RowDataPacket } from 'mysql2/promise';
import type { AiAttackCampaignState, AttackCampaignStatus, AttackCampaignTarget } from '@mooo/ai';
import { pool } from '../connection.js';

export interface AiAttackCampaignRecord extends AiAttackCampaignState {
  playerId: number;
}

const STATUSES = new Set<AttackCampaignStatus>(['pending', 'active', 'completed', 'abandoned']);

function parseStatus(value: unknown): AttackCampaignStatus {
  return STATUSES.has(value as AttackCampaignStatus) ? (value as AttackCampaignStatus) : 'pending';
}

function parseTargets(value: unknown): AttackCampaignTarget[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          !!item && typeof item === 'object' && typeof item.planetId === 'number'
      )
      .map((item) => ({
        planetId: Number(item.planetId),
        starId: Number(item.starId ?? 0),
        origin: item.origin === 'expansion' ? 'expansion' : 'initial',
        addedTurn: Number(item.addedTurn ?? 0),
      }));
  } catch {
    return [];
  }
}

function parseRow(row: RowDataPacket): AiAttackCampaignRecord {
  return {
    playerId: row.player_id as number,
    opponentId: row.opponent_id as number,
    targetPlanets: parseTargets(row.target_planets),
    status: parseStatus(row.status),
    capturedInitialTargets: Number(row.captured_initial_targets ?? 0),
    unwinnableTurns: Number(row.unwinnable_turns ?? 0),
    createdTurn: Number(row.created_turn ?? 0),
    updatedTurn: Number(row.updated_turn ?? 0),
    abandonedTurn: Number(row.abandoned_turn ?? 0),
    abandonReason: String(row.abandon_reason ?? ''),
  };
}

export const AiAttackCampaignsRepo = {
  async getForPlayer(playerId: number): Promise<Map<number, AiAttackCampaignRecord>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT player_id, opponent_id, target_planets, status, captured_initial_targets, unwinnable_turns, created_turn, updated_turn, abandoned_turn, abandon_reason FROM ai_attack_campaigns WHERE player_id = ?`,
      [playerId]
    );
    return new Map(
      rows.map((row) => {
        const record = parseRow(row);
        return [record.opponentId, record];
      })
    );
  },

  async get(playerId: number, opponentId: number): Promise<AiAttackCampaignRecord | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT player_id, opponent_id, target_planets, status, captured_initial_targets, unwinnable_turns, created_turn, updated_turn, abandoned_turn, abandon_reason FROM ai_attack_campaigns WHERE player_id = ? AND opponent_id = ?`,
      [playerId, opponentId]
    );
    return rows[0] ? parseRow(rows[0]) : null;
  },

  async upsert(record: AiAttackCampaignRecord): Promise<void> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT player_id FROM ai_attack_campaigns WHERE player_id = ? AND opponent_id = ?',
      [record.playerId, record.opponentId]
    );
    const values = [
      JSON.stringify(record.targetPlanets),
      record.status,
      record.capturedInitialTargets,
      record.unwinnableTurns,
      record.createdTurn,
      record.updatedTurn,
      record.abandonedTurn,
      record.abandonReason,
    ];
    if (rows.length > 0) {
      await pool.execute(
        `UPDATE ai_attack_campaigns
         SET target_planets = ?, status = ?, captured_initial_targets = ?, unwinnable_turns = ?,
             created_turn = ?, updated_turn = ?, abandoned_turn = ?, abandon_reason = ?
         WHERE player_id = ? AND opponent_id = ?`,
        [...values, record.playerId, record.opponentId]
      );
      return;
    }
    await pool.execute(
      `INSERT INTO ai_attack_campaigns
       (target_planets, status, captured_initial_targets, unwinnable_turns,
        created_turn, updated_turn, abandoned_turn, abandon_reason, player_id, opponent_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...values, record.playerId, record.opponentId]
    );
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM ai_attack_campaigns');
  },
};
