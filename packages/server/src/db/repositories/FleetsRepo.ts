import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import type { Fleet } from '@mooo/shared';

export const FleetsRepo = {
  async getAll(): Promise<Fleet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, owner_id, name FROM fleets',
    );
    return rows as Fleet[];
  },

  async getByOwner(ownerId: number): Promise<Fleet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, owner_id, name FROM fleets WHERE owner_id = ?',
      [ownerId],
    );
    return rows as Fleet[];
  },

  async getById(id: number): Promise<Fleet | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, owner_id, name FROM fleets WHERE id = ?',
      [id],
    );
    return (rows as Fleet[])[0] ?? null;
  },

  async insert(ownerId: number, name: string): Promise<Fleet> {
    const [result] = await pool.execute<ResultSetHeader>(
      'INSERT INTO fleets (owner_id, name) VALUES (?, ?)',
      [ownerId, name],
    );
    return { id: result.insertId, owner_id: ownerId, name };
  },

  async update(fleet: Fleet): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      'UPDATE fleets SET name = ? WHERE id = ? AND owner_id = ?',
      [fleet.name, fleet.id, fleet.owner_id],
    );
    return result.affectedRows;
  },

  async deleteById(id: number): Promise<void> {
    await pool.execute('DELETE FROM fleets WHERE id = ?', [id]);
  },

  async countByOwner(ownerId: number): Promise<number> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT COUNT(*) AS cnt FROM fleets WHERE owner_id = ?',
      [ownerId],
    );
    return Number((rows[0] as RowDataPacket).cnt);
  },

  /**
   * Find fleet IDs that have no remaining ships.
   */
  async getEmptyFleetIds(): Promise<number[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT f.id FROM fleets f
        LEFT JOIN ships s ON s.fleet_id = f.id
        WHERE s.id IS NULL`,
    );
    return (rows as RowDataPacket[]).map((r) => r.id as number);
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM fleets');
    await resetAutoIncrement('fleets');
  },
};
