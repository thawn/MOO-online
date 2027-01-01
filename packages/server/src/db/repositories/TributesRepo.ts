import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../connection.js';

export interface TributeRecord {
  payerId: number;
  recipientId: number;
  amountPerTurn: number;
  duration: number;
  turnsRemaining: number;
  remainingPayments: number;
  totalStandingDelta: number;
  standingTurnShare: number;
  standingAppliedSoFar: number;
  createdTurn: number;
}

export const TributesRepo = {
  async create(
    payerId: number,
    recipientId: number,
    amountPerTurn: number,
    duration: number,
    totalStandingDelta: number,
    standingTurnShare: number,
    immediateDelta: number,
    createdTurn: number
  ): Promise<void> {
    await pool.execute(
      'INSERT INTO player_tributes (payer_id, recipient_id, amount_per_turn, duration, turns_remaining, remaining_payments, total_standing_delta, standing_turn_share, standing_applied_so_far, created_turn) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        payerId,
        recipientId,
        amountPerTurn,
        duration,
        duration,
        Math.max(0, duration - 1),
        totalStandingDelta,
        standingTurnShare,
        immediateDelta,
        createdTurn,
      ]
    );
  },

  async get(payerId: number, recipientId: number): Promise<TributeRecord | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT payer_id, recipient_id, amount_per_turn, duration, turns_remaining, remaining_payments, total_standing_delta, standing_turn_share, standing_applied_so_far, created_turn FROM player_tributes WHERE payer_id = ? AND recipient_id = ?',
      [payerId, recipientId]
    );
    if (rows.length === 0) return null;
    return {
      payerId: rows[0].payer_id as number,
      recipientId: rows[0].recipient_id as number,
      amountPerTurn: rows[0].amount_per_turn as number,
      duration: rows[0].duration as number,
      turnsRemaining: rows[0].turns_remaining as number,
      remainingPayments: rows[0].remaining_payments as number,
      totalStandingDelta: rows[0].total_standing_delta as number,
      standingTurnShare: rows[0].standing_turn_share as number,
      standingAppliedSoFar: rows[0].standing_applied_so_far as number,
      createdTurn: rows[0].created_turn as number,
    };
  },

  async getForPlayer(playerId: number): Promise<Map<number, TributeRecord>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT payer_id, recipient_id, amount_per_turn, duration, turns_remaining, remaining_payments, total_standing_delta, standing_turn_share, standing_applied_so_far, created_turn FROM player_tributes WHERE payer_id = ? OR recipient_id = ?',
      [playerId, playerId]
    );
    return new Map(
      rows.map((r) => [
        (r.payer_id as number) === playerId ? (r.recipient_id as number) : (r.payer_id as number),
        {
          payerId: r.payer_id as number,
          recipientId: r.recipient_id as number,
          amountPerTurn: r.amount_per_turn as number,
          duration: r.duration as number,
          turnsRemaining: r.turns_remaining as number,
          remainingPayments: r.remaining_payments as number,
          totalStandingDelta: r.total_standing_delta as number,
          standingTurnShare: r.standing_turn_share as number,
          standingAppliedSoFar: r.standing_applied_so_far as number,
          createdTurn: r.created_turn as number,
        },
      ])
    );
  },

  async delete(payerId: number, recipientId: number): Promise<void> {
    await pool.execute('DELETE FROM player_tributes WHERE payer_id = ? AND recipient_id = ?', [
      payerId,
      recipientId,
    ]);
  },

  async decrementPayments(payerId: number, recipientId: number): Promise<void> {
    await pool.execute(
      'UPDATE player_tributes SET remaining_payments = remaining_payments - 1 WHERE payer_id = ? AND recipient_id = ?',
      [payerId, recipientId]
    );
  },

  async decrementTurns(payerId: number, recipientId: number): Promise<void> {
    await pool.execute(
      'UPDATE player_tributes SET turns_remaining = turns_remaining - 1 WHERE payer_id = ? AND recipient_id = ?',
      [payerId, recipientId]
    );
  },

  async deleteExpired(): Promise<void> {
    await pool.execute('DELETE FROM player_tributes WHERE turns_remaining <= 0');
  },

  async addAppliedStanding(payerId: number, recipientId: number, delta: number): Promise<void> {
    await pool.execute(
      'UPDATE player_tributes SET standing_applied_so_far = standing_applied_so_far + ? WHERE payer_id = ? AND recipient_id = ?',
      [delta, payerId, recipientId]
    );
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM player_tributes');
  },
};
