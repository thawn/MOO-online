import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../connection.js';
import type { TreatyType } from '@mooo/shared';

export interface TreatyRecord {
  player1Id: number; // always min(id1, id2)
  player2Id: number; // always max(id1, id2)
  treatyType: TreatyType;
  tradeActive: boolean;
  jointResearchActive: boolean;
  lastProposalTurn: number;
  lastStandingImprovedTurn: number;
  createdTurn: number;
  goodwillTarget: number;
  goodwillTurnsRemaining: number;
  goodwillRemaining1To2: number;
  goodwillRemaining2To1: number;
}

function parseTreatyRow(row: RowDataPacket): TreatyRecord {
  return {
    player1Id: row.player1_id as number,
    player2Id: row.player2_id as number,
    treatyType: row.treaty_type as TreatyType,
    tradeActive: !!row.trade_active,
    jointResearchActive: !!row.joint_research_active,
    lastProposalTurn: row.last_proposal_turn as number,
    lastStandingImprovedTurn: row.last_standing_improved_turn as number,
    createdTurn: row.created_turn as number,
    goodwillTarget: Number(row.goodwill_target ?? 0),
    goodwillTurnsRemaining: Number(row.goodwill_turns_remaining ?? 0),
    goodwillRemaining1To2: Number(row.goodwill_remaining_1_to_2 ?? 0),
    goodwillRemaining2To1: Number(row.goodwill_remaining_2_to_1 ?? 0),
  };
}

/** Order two player IDs so player1 < player2. */
function orderByPlayerIds(id1: number, id2: number): [number, number] {
  return id1 < id2 ? [id1, id2] : [id2, id1];
}

async function upsertTrackingField(
  p1: number,
  p2: number,
  field: 'last_proposal_turn' | 'last_standing_improved_turn',
  turn: number
): Promise<void> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT player1_id FROM player_treaty_tracking WHERE player1_id = ? AND player2_id = ?',
    [p1, p2]
  );
  if (rows.length > 0) {
    await pool.execute(
      field === 'last_proposal_turn'
        ? 'UPDATE player_treaty_tracking SET last_proposal_turn = ? WHERE player1_id = ? AND player2_id = ?'
        : 'UPDATE player_treaty_tracking SET last_standing_improved_turn = ? WHERE player1_id = ? AND player2_id = ?',
      [turn, p1, p2]
    );
  } else {
    const proposal = field === 'last_proposal_turn' ? turn : 0;
    const improved = field === 'last_standing_improved_turn' ? turn : 0;
    await pool.execute(
      'INSERT INTO player_treaty_tracking (player1_id, player2_id, last_proposal_turn, last_standing_improved_turn) VALUES (?, ?, ?, ?)',
      [p1, p2, proposal, improved]
    );
  }
}

async function getTrackingField(
  p1: number,
  p2: number,
  field: 'last_proposal_turn' | 'last_standing_improved_turn'
): Promise<number> {
  const trackingSql =
    field === 'last_proposal_turn'
      ? 'SELECT last_proposal_turn AS value FROM player_treaty_tracking WHERE player1_id = ? AND player2_id = ?'
      : 'SELECT last_standing_improved_turn AS value FROM player_treaty_tracking WHERE player1_id = ? AND player2_id = ?';
  const [rows] = await pool.execute<RowDataPacket[]>(trackingSql, [p1, p2]);
  if (rows.length > 0) return Number(rows[0].value ?? 0);
  const treatySql =
    field === 'last_proposal_turn'
      ? 'SELECT last_proposal_turn AS value FROM player_treaties WHERE player1_id = ? AND player2_id = ?'
      : 'SELECT last_standing_improved_turn AS value FROM player_treaties WHERE player1_id = ? AND player2_id = ?';
  const [treatyRows] = await pool.execute<RowDataPacket[]>(treatySql, [p1, p2]);
  return treatyRows.length > 0 ? Number(treatyRows[0].value ?? 0) : 0;
}

export const TreatiesRepo = {
  async getAll(): Promise<TreatyRecord[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT player1_id, player2_id, treaty_type, trade_active, joint_research_active, last_proposal_turn, last_standing_improved_turn, created_turn, goodwill_target, goodwill_turns_remaining, goodwill_remaining_1_to_2, goodwill_remaining_2_to_1 FROM player_treaties'
    );
    return rows.map(parseTreatyRow);
  },

  async getPlayerTreaty(playerId: number, opponentId: number): Promise<TreatyRecord | null> {
    const [p1, p2] = orderByPlayerIds(playerId, opponentId);
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT player1_id, player2_id, treaty_type, trade_active, joint_research_active, last_proposal_turn, last_standing_improved_turn, created_turn, goodwill_target, goodwill_turns_remaining, goodwill_remaining_1_to_2, goodwill_remaining_2_to_1 FROM player_treaties WHERE player1_id = ? AND player2_id = ?',
      [p1, p2]
    );
    return rows[0] ? parseTreatyRow(rows[0]) : null;
  },

  async getPlayerTreaties(playerId: number): Promise<Map<number, TreatyRecord>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT player1_id, player2_id, treaty_type, trade_active, joint_research_active, last_proposal_turn, last_standing_improved_turn, created_turn, goodwill_target, goodwill_turns_remaining, goodwill_remaining_1_to_2, goodwill_remaining_2_to_1 FROM player_treaties WHERE (player1_id = ? OR player2_id = ?) AND player1_id != player2_id',
      [playerId, playerId]
    );
    return new Map(
      rows.map((r) => {
        const opponentId = r.player1_id === playerId ? r.player2_id : r.player1_id;
        const record = parseTreatyRow(r);
        return [opponentId as number, record];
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
      if (treatyType === 'trade' || treatyType === 'joint_research') {
        const column = treatyType === 'trade' ? 'trade_active' : 'joint_research_active';
        await pool.execute(
          `UPDATE player_treaties SET ${column} = 1, last_proposal_turn = ? WHERE player1_id = ? AND player2_id = ?`,
          [lastProposalTurn, p1, p2]
        );
      } else {
        await pool.execute(
          'UPDATE player_treaties SET treaty_type = ?, trade_active = ?, joint_research_active = ?, last_proposal_turn = ?, created_turn = ? WHERE player1_id = ? AND player2_id = ?',
          [
            treatyType,
            treatyType === 'war' ? 0 : Number(existing.tradeActive),
            treatyType === 'war' ? 0 : Number(existing.jointResearchActive),
            lastProposalTurn,
            createdTurn,
            p1,
            p2,
          ]
        );
      }
    } else {
      await pool.execute(
        'INSERT INTO player_treaties (player1_id, player2_id, treaty_type, trade_active, joint_research_active, last_proposal_turn, last_standing_improved_turn, created_turn) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
        [
          p1,
          p2,
          treatyType,
          Number(treatyType === 'trade'),
          Number(treatyType === 'joint_research'),
          lastProposalTurn,
          createdTurn,
        ]
      );
    }
    await upsertTrackingField(p1, p2, 'last_proposal_turn', lastProposalTurn);
  },

  async setGoodwill(
    player1Id: number,
    player2Id: number,
    target: number,
    turnsRemaining: number,
    remaining1To2: number,
    remaining2To1: number
  ): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    const firstToSecond = player1Id < player2Id ? remaining1To2 : remaining2To1;
    const secondToFirst = player1Id < player2Id ? remaining2To1 : remaining1To2;
    await pool.execute(
      'UPDATE player_treaties SET goodwill_target = ?, goodwill_turns_remaining = ?, goodwill_remaining_1_to_2 = ?, goodwill_remaining_2_to_1 = ? WHERE player1_id = ? AND player2_id = ?',
      [target, turnsRemaining, firstToSecond, secondToFirst, p1, p2]
    );
  },

  async updateGoodwill(
    player1Id: number,
    player2Id: number,
    turnsRemaining: number,
    remaining1To2: number,
    remaining2To1: number
  ): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    await pool.execute(
      'UPDATE player_treaties SET goodwill_turns_remaining = ?, goodwill_remaining_1_to_2 = ?, goodwill_remaining_2_to_1 = ? WHERE player1_id = ? AND player2_id = ?',
      [turnsRemaining, remaining1To2, remaining2To1, p1, p2]
    );
  },

  async clearGoodwill(player1Id: number, player2Id: number): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    await pool.execute(
      'UPDATE player_treaties SET goodwill_target = 0, goodwill_turns_remaining = 0, goodwill_remaining_1_to_2 = 0, goodwill_remaining_2_to_1 = 0 WHERE player1_id = ? AND player2_id = ?',
      [p1, p2]
    );
  },

  async setLastProposalTurn(player1Id: number, player2Id: number, turn: number): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    await upsertTrackingField(p1, p2, 'last_proposal_turn', turn);
    const existing = await this.getPlayerTreaty(player1Id, player2Id);
    if (existing) {
      await pool.execute(
        'UPDATE player_treaties SET last_proposal_turn = ? WHERE player1_id = ? AND player2_id = ?',
        [turn, p1, p2]
      );
    }
  },

  async getLastProposalTurn(player1Id: number, player2Id: number): Promise<number> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    return getTrackingField(p1, p2, 'last_proposal_turn');
  },

  async setStandingImprovedTurn(player1Id: number, player2Id: number, turn: number): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    await upsertTrackingField(p1, p2, 'last_standing_improved_turn', turn);
    const existing = await this.getPlayerTreaty(player1Id, player2Id);
    if (existing) {
      await pool.execute(
        'UPDATE player_treaties SET last_standing_improved_turn = ? WHERE player1_id = ? AND player2_id = ?',
        [turn, p1, p2]
      );
    }
  },

  async getStandingImprovedTurn(player1Id: number, player2Id: number): Promise<number> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    return getTrackingField(p1, p2, 'last_standing_improved_turn');
  },

  async getTrackingForPlayer(playerId: number): Promise<Map<number, number>> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT player1_id, player2_id, last_proposal_turn FROM player_treaty_tracking WHERE player1_id = ? OR player2_id = ?',
      [playerId, playerId]
    );
    return new Map(
      rows.map((r) => {
        const opponentId =
          (r.player1_id as number) === playerId
            ? (r.player2_id as number)
            : (r.player1_id as number);
        return [opponentId, Number(r.last_proposal_turn ?? 0)];
      })
    );
  },

  async deleteTreaty(player1Id: number, player2Id: number): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    const existing = await this.getPlayerTreaty(player1Id, player2Id);
    const keepTrade = existing?.tradeActive && existing.treatyType !== 'trade';
    const keepResearch = existing?.jointResearchActive && existing.treatyType !== 'joint_research';
    if (keepTrade || keepResearch) {
      const nextType = keepTrade ? 'trade' : 'joint_research';
      await pool.execute(
        'UPDATE player_treaties SET treaty_type = ?, goodwill_target = 0, goodwill_turns_remaining = 0, goodwill_remaining_1_to_2 = 0, goodwill_remaining_2_to_1 = 0 WHERE player1_id = ? AND player2_id = ?',
        [nextType, p1, p2]
      );
      return;
    }
    await pool.execute('DELETE FROM player_treaties WHERE player1_id = ? AND player2_id = ?', [
      p1,
      p2,
    ]);
  },

  async deleteIndependentAgreement(
    player1Id: number,
    player2Id: number,
    agreementType: 'trade' | 'joint_research'
  ): Promise<void> {
    const [p1, p2] = orderByPlayerIds(player1Id, player2Id);
    const existing = await this.getPlayerTreaty(player1Id, player2Id);
    if (!existing) return;
    const column = agreementType === 'trade' ? 'trade_active' : 'joint_research_active';
    const otherFlag =
      agreementType === 'trade' ? existing.jointResearchActive : existing.tradeActive;
    if (existing.treatyType === agreementType) {
      if (!otherFlag) {
        await pool.execute('DELETE FROM player_treaties WHERE player1_id = ? AND player2_id = ?', [
          p1,
          p2,
        ]);
        return;
      }
      const otherType = agreementType === 'trade' ? 'joint_research' : 'trade';
      await pool.execute(
        `UPDATE player_treaties SET treaty_type = ?, ${column} = 0 WHERE player1_id = ? AND player2_id = ?`,
        [otherType, p1, p2]
      );
      return;
    }
    await pool.execute(
      `UPDATE player_treaties SET ${column} = 0 WHERE player1_id = ? AND player2_id = ?`,
      [p1, p2]
    );
  },

  async deleteTrade(player1Id: number, player2Id: number): Promise<void> {
    await this.deleteIndependentAgreement(player1Id, player2Id, 'trade');
  },

  async deleteJointResearch(player1Id: number, player2Id: number): Promise<void> {
    await this.deleteIndependentAgreement(player1Id, player2Id, 'joint_research');
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM player_treaties');
    await pool.execute('DELETE FROM player_treaty_tracking');
  },
};
