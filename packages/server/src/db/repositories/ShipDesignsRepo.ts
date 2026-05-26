import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool } from '../connection.js';
import type { ShipDesign } from '@mooo/shared';

function parseDesign(row: RowDataPacket): ShipDesign {
  const r = row as unknown as Record<string, unknown>;
  return {
    ...(r as unknown as ShipDesign),
    components: typeof r.components === 'string' ? JSON.parse(r.components) : (r.components as string[]),
  };
}

export const ShipDesignsRepo = {
  /** Get all designs (predefined + player-created) */
  async getAll(): Promise<ShipDesign[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, name, hull_size, components, owner_id, is_predefined
       FROM ship_designs`,
    );
    return rows.map(parseDesign);
  },

  /** Get all predefined designs (available to all players) */
  async getPredefined(): Promise<ShipDesign[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, name, hull_size, components, owner_id, is_predefined
       FROM ship_designs WHERE is_predefined = 1`,
    );
    return rows.map(parseDesign);
  },

  /** Get all designs available to a player (predefined + their own) */
  async getForPlayer(owner_id: number): Promise<ShipDesign[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, name, hull_size, components, owner_id, is_predefined
       FROM ship_designs WHERE is_predefined = 1 OR owner_id = ?`,
      [owner_id],
    );
    return rows.map(parseDesign);
  },

  async getById(id: number): Promise<ShipDesign | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, name, hull_size, components, owner_id, is_predefined
       FROM ship_designs WHERE id = ?`,
      [id],
    );
    return rows[0] ? parseDesign(rows[0]) : null;
  },

  async create(
    name: string,
    hull_size: string,
    components: string[],
    owner_id: number,
  ): Promise<ShipDesign> {
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO ship_designs (name, hull_size, components, owner_id, is_predefined)
       VALUES (?, ?, ?, ?, 0)`,
      [name, hull_size, JSON.stringify(components), owner_id],
    );
    const design = await ShipDesignsRepo.getById(result.insertId);
    if (!design) throw new Error('Failed to retrieve created ship design');
    return design;
  },

  async deleteById(id: number, owner_id: number): Promise<void> {
    const [result] = await pool.execute<ResultSetHeader>(
      'DELETE FROM ship_designs WHERE id = ? AND is_predefined = 0 AND owner_id = ?',
      [id, owner_id],
    );
    if (result.affectedRows === 0) {
      throw new Error('Design not found or cannot be deleted');
    }
  },

  async deleteAll(): Promise<void> {
    // Only delete non-predefined designs
    await pool.execute('DELETE FROM ship_designs WHERE is_predefined = 0');
  },
};
