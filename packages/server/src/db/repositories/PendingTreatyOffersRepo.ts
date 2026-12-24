import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../connection.js';
import type { TreatySweeteners, TreatyType } from '@mooo/shared';

export type PendingTreatyOfferStatus = 'pending' | 'accepted' | 'declined';

export interface PendingTreatyOfferRecord {
  id: number;
  proposerId: number;
  recipientId: number;
  treatyType: TreatyType;
  turnNumber: number;
  status: PendingTreatyOfferStatus;
  sweeteners: TreatySweeteners;
  counterAttempted: boolean;
}

export function emptySweeteners(): TreatySweeteners {
  return { credits: 0, techIds: [], planetIds: [] };
}

function parseSweeteners(raw: unknown): TreatySweeteners {
  try {
    const parsed = JSON.parse(String(raw ?? '{}')) as Partial<TreatySweeteners>;
    return {
      credits: Number.isFinite(parsed.credits) ? Math.max(0, Math.floor(parsed.credits!)) : 0,
      techIds: Array.isArray(parsed.techIds)
        ? [...new Set(parsed.techIds.filter((id) => Number.isInteger(id) && id > 0))]
        : [],
      planetIds: Array.isArray(parsed.planetIds)
        ? [...new Set(parsed.planetIds.filter((id) => Number.isInteger(id) && id > 0))]
        : [],
    };
  } catch {
    return emptySweeteners();
  }
}

function parseRow(row: RowDataPacket): PendingTreatyOfferRecord {
  return {
    id: row.id as number,
    proposerId: row.proposer_id as number,
    recipientId: row.recipient_id as number,
    treatyType: row.treaty_type as TreatyType,
    turnNumber: row.turn_number as number,
    status: row.status as PendingTreatyOfferStatus,
    sweeteners: parseSweeteners(row.sweeteners),
    counterAttempted: Boolean(row.counter_attempted),
  };
}

export const PendingTreatyOffersRepo = {
  async getAll(): Promise<PendingTreatyOfferRecord[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, proposer_id, recipient_id, treaty_type, turn_number, status, sweeteners, counter_attempted FROM pending_treaty_offers order by id'
    );
    return rows.map(parseRow);
  },

  async getById(id: number): Promise<PendingTreatyOfferRecord | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, proposer_id, recipient_id, treaty_type, turn_number, status, sweeteners, counter_attempted FROM pending_treaty_offers WHERE id = ?',
      [id]
    );
    return rows[0] ? parseRow(rows[0]) : null;
  },

  async getForRecipient(recipientId: number): Promise<PendingTreatyOfferRecord[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, proposer_id, recipient_id, treaty_type, turn_number, status, sweeteners, counter_attempted FROM pending_treaty_offers WHERE recipient_id = ? ORDER BY id',
      [recipientId]
    );
    return rows.map(parseRow);
  },

  async getPendingForRecipient(recipientId: number): Promise<PendingTreatyOfferRecord[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      "SELECT id, proposer_id, recipient_id, treaty_type, turn_number, status, sweeteners, counter_attempted FROM pending_treaty_offers WHERE recipient_id = ? AND status = 'pending' ORDER BY id",
      [recipientId]
    );
    return rows.map(parseRow);
  },

  async create(
    proposerId: number,
    recipientId: number,
    treatyType: TreatyType,
    turnNumber: number,
    sweeteners: TreatySweeteners = emptySweeteners()
  ): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      'INSERT INTO pending_treaty_offers (proposer_id, recipient_id, treaty_type, turn_number, status, sweeteners, counter_attempted) VALUES (?, ?, ?, ?, ?, ?, 0)',
      [
        proposerId,
        recipientId,
        treatyType,
        turnNumber,
        'pending',
        JSON.stringify({
          credits: sweeteners.credits,
          techIds: sweeteners.techIds,
          planetIds: sweeteners.planetIds,
        }),
      ]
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

  async setCounterAttempted(id: number, attempted: boolean): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      'UPDATE pending_treaty_offers SET counter_attempted = ? WHERE id = ?',
      [attempted ? 1 : 0, id]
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
