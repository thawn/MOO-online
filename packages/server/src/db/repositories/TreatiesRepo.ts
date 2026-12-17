import type { RowDataPacket } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import type { TreatyType } from '@mooo/shared';

export interface TreatyRecord {
  player1Id: number; // always min(id1, id2)
  player2Id: number; // always max(id1, id2)
  treatyType: TreatyType;
  tradeActive: boolean;
  lastProposalTurn: number;
  lastStandingImprovedTurn: number;
  createdTurn: number;
}

/** Order two player IDs so player1 < player2. */
function orderByPlayerIds(id1: number, id2: number): [number, number] {
  return id1 < id2 ? [id1, id2] : [id2, id1];
}

export const TreatiesRepo = {
  async getAll(): Promise<TreatyRecord[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT player1_id, player2_id, treaty_type, trade_active, last_proposal_turn, last_standing_improved_turn, created_turn FROM player_treaties'
    );
    return rows.map((row) => ({
      player1Id: row.player1_id as number,
      player2Id: row.player2_id as number,
      treatyType: row.treaty_type as TreatyType,
      tradeActive: !!row.trade_active,
      lastProposalTurn: row.last_proposal_turn as number,
      lastStandingImprovedTurn: row.last_standing_improved_turn as number,
      createdTurn: row.created_turn as number,
    }));
  },

  async getPlayerTreaty(playerId: number, opponentId: number): Promise<TreatyRecord | null> {
    const [p1, p2] = orderByPlayerIds(playerId, opponentId);
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT player1_id, player2_id, treaty_type, trade_active, last_proposal_turn, last_standing_improved_turn, created_turn FROM player_treaties WHERE player1_id = ? AND player2_id = ?',
      [p1, p2]
    );
    if (rows.length === 0) return null;
    return {
      player1Id: rows[0].player1_id as number,
      player2Id: rows[0].player2_id as number,
      treatyType: rows[0].treaty_type as TreatyType,
      tradeActive: !!rows[0].trade_active,
      lastProposalTurn: rows[0].last_proposal_turn as number,
      lastStandingImprovedTurn: rows[0].last_standing_improved_turn as number,
      createdTurn: rows[0].created_turn as number,
    };
  },

  async getPlayerTreaties(playerId: number): Promise<Map<number, TreatyRecord>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT player1_id, player2_id, treaty_type, trade_active, last_proposal_turn, last_standing_improved_turn, created_turn FROM player_treaties WHERE (player1_id = ? OR player2_id = ?) AND player1_id != player2_id',
      [playerId, playerId]
    );
    return new Map(
      rows.map((r) => {
        const opponentId = r.player1_id === playerId ? r.player2_id : r.player1_id;
        return [
          opponentId as number,
          {
            player1Id: r.player1_id as number,
            player2Id: r.player2_id as number,
            treatyType: r.treaty_type as TreatyType,
            tradeActive: !!r.trade_active,
            lastProposalTurn: r.last_proposal_turn as number,
            lastStandingImprovedTurn: r.last_standing_improved_turn as number,
            createdTurn: r.created_turn as number,
          },
        ];
      })
    );
  },

  async createOrReplace(
    player1Id: number,
    player2Id: number,
    treatyType: TreatyType,
    createdTurn: number,
    lastProposalTurn: number
  ): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    const existing = await this.getPlayerTreaty(player1Id, player2Id);
    if (existing) {
      if (treatyType === 'trade') {
        await pool.execute(
          'UPDATE player_treaties SET trade_active = 1, last_proposal_turn = ? WHERE player1_id = ? AND player2_id = ?',
          [lastProposalTurn, p1, p2]
        );
      } else {
        await pool.execute(
          'UPDATE player_treaties SET treaty_type = ?, trade_active = ?, last_proposal_turn = ?, created_turn = ? WHERE player1_id = ? AND player2_id = ?',
          [
            treatyType,
            treatyType === 'war' ? 0 : Number(existing.tradeActive),
            lastProposalTurn,
            createdTurn,
            p1,
            p2,
          ]
        );
      }
    } else {
      await pool.execute(
        'INSERT INTO player_treaties (player1_id, player2_id, treaty_type, trade_active, last_proposal_turn, last_standing_improved_turn, created_turn) VALUES (?, ?, ?, ?, ?, 0, ?)',
        [p1, p2, treatyType, Number(treatyType === 'trade'), lastProposalTurn, createdTurn]
      );
    }
  },

  async updateTreatyType(
    player1Id: number,
    player2Id: number,
    treatyType: TreatyType
  ): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    await pool.execute(
      'UPDATE player_treaties SET treaty_type = ?, trade_active = CASE WHEN ? = ? THEN 0 ELSE trade_active END WHERE player1_id = ? AND player2_id = ?',
      [treatyType, treatyType, 'war', p1, p2]
    );
  },

  async setLastProposalTurn(player1Id: number, player2Id: number, turn: number): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    const existing = await this.getPlayerTreaty(player1Id, player2Id);
    if (existing) {
      await pool.execute(
        'UPDATE player_treaties SET last_proposal_turn = ? WHERE player1_id = ? AND player2_id = ?',
        [turn, p1, p2]
      );
    } else {
      await pool.execute(
        "INSERT INTO player_treaties (player1_id, player2_id, treaty_type, last_proposal_turn, last_standing_improved_turn, created_turn) VALUES (?, ?, 'peace', ?, 0, ?)",
        [p1, p2, turn, turn]
      );
    }
  },

  async getLastProposalTurn(player1Id: number, player2Id: number): Promise<number> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT last_proposal_turn FROM player_treaties WHERE player1_id = ? AND player2_id = ?',
      [p1, p2]
    );
    if (rows.length === 0) return 0;
    return rows[0].last_proposal_turn as number;
  },

  async setStandingImprovedTurn(player1Id: number, player2Id: number, turn: number): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    const existing = await this.getPlayerTreaty(player1Id, player2Id);
    if (existing) {
      await pool.execute(
        'UPDATE player_treaties SET last_standing_improved_turn = ? WHERE player1_id = ? AND player2_id = ?',
        [turn, p1, p2]
      );
    } else {
      await pool.execute(
        "INSERT INTO player_treaties (player1_id, player2_id, treaty_type, last_proposal_turn, last_standing_improved_turn, created_turn) VALUES (?, ?, 'peace', 0, ?, ?)",
        [p1, p2, turn, turn]
      );
    }
  },

  async getStandingImprovedTurn(player1Id: number, player2Id: number): Promise<number> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT last_standing_improved_turn FROM player_treaties WHERE player1_id = ? AND player2_id = ?',
      [p1, p2]
    );
    if (rows.length === 0) return 0;
    return rows[0].last_standing_improved_turn as number;
  },

  async deleteTreaty(player1Id: number, player2Id: number): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    const existing = await this.getPlayerTreaty(player1Id, player2Id);
    if (existing?.tradeActive && existing.treatyType !== 'trade') {
      await pool.execute(
        "UPDATE player_treaties SET treaty_type = 'trade' WHERE player1_id = ? AND player2_id = ?",
        [p1, p2]
      );
      return;
    }
    await pool.execute('DELETE FROM player_treaties WHERE player1_id = ? AND player2_id = ?', [
      p1,
      p2,
    ]);
  },

  async deleteTrade(player1Id: number, player2Id: number): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    const existing = await this.getPlayerTreaty(player1Id, player2Id);
    if (existing?.treatyType === 'trade') {
      await this.deleteTreaty(player1Id, player2Id);
    } else {
      await pool.execute(
        'UPDATE player_treaties SET trade_active = 0 WHERE player1_id = ? AND player2_id = ?',
        [p1, p2]
      );
    }
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM player_treaties');
    await resetAutoIncrement('player_treaties');
  },
};
