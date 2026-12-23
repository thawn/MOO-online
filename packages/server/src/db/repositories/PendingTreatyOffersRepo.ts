import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../connection.js';
import type { TreatyType } from '@mooo/shared';

export type PendingTreatyOfferStatus = 'pending' | 'accepted' | 'declined';

export interface PendingTreatyOfferRecord {
  id: number;
  proposerId: number;
  recipientId: number;
  treatyType: TreatyType;
  turnNumber: number;
  status: PendingTreatyOfferStatus;
}

function parseRow(row: RowDataPacket): PendingTreatyOfferRecord {
  return {
    id: row.id as number,
    proposerId: row.proposer_id as number,
    recipientId: row.recipient_id as number,
    treatyType: row.treaty_type as TreatyType,
    turnNumber: row.turn_number as number,
    status: row.status as PendingTreatyOfferStatus,
  };
}

export const PendingTreatyOffersRepo = {
  async getAll(): Promise<PendingTreatyOfferRecord[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, proposer_id, recipient_id, treaty_type, turn_number, status FROM pending_treaty_offers order by id'
    );
    return rows.map(parseRow);
  },

  async getById(id: number): Promise<PendingTreatyOfferRecord | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, proposer_id, recipient_id, treaty_type, turn_number, status FROM pending_treaty_offers WHERE id = ?',
      [id]
    );
    return rows[0] ? parseRow(rows[0]) : null;
  },

  async getForRecipient(recipientId: number): Promise<PendingTreatyOfferRecord[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, proposer_id, recipient_id, treaty_type, turn_number, status FROM pending_treaty_offers WHERE recipient_id = ? ORDER BY id',
      [recipientId]
    );
    return rows.map(parseRow);
  },

  async getPendingForRecipient(recipientId: number): Promise<PendingTreatyOfferRecord[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      "SELECT id, proposer_id, recipient_id, treaty_type, turn_number, status FROM pending_treaty_offers WHERE recipient_id = ? AND status = 'pending' ORDER BY id",
      [recipientId]
    );
    return rows.map(parseRow);
  },

  async create(
    proposerId: number,
    recipientId: number,
    treatyType: TreatyType,
    turnNumber: number
  ): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      'INSERT INTO pending_treaty_offers (proposer_id, recipient_id, treaty_type, turn_number, status) VALUES (?, ?, ?, ?, ?)',
      [proposerId, recipientId, treatyType, turnNumber, 'pending']
    );
    return result.insertId;
  },

  async setStatus(id: number, status: PendingTreatyOfferStatus): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      'UPDATE pending_treaty_offers SET status = ? WHERE id = ?',
      [status, id]
    );
    return result.affectedRows;
  },

  async deleteForTurn(turnNumber: number): Promise<void> {
    await pool.execute('DELETE FROM pending_treaty_offers WHERE turn_number = ?', [turnNumber]);
  },

  async deleteOlderThan(turnNumber: number): Promise<void> {
    await pool.execute('DELETE FROM pending_treaty_offers WHERE turn_number < ?', [turnNumber]);
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM pending_treaty_offers');
  },
};
