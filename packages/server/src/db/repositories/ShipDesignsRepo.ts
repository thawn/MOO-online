import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool } from '../connection.js';
import type { ShipDesign } from '@mooo/shared';
import { validateShipDesign } from '@mooo/shared';
import { GameConfigRepo } from './GameConfigRepo.js';

function parseDesign(row: RowDataPacket): ShipDesign {
  const r = row as unknown as Record<string, unknown>;
  return {
    ...(r as unknown as ShipDesign),
    components:
      typeof r.components === 'string' ? JSON.parse(r.components) : (r.components as string[]),
  };
}

export const ShipDesignsRepo = {
  /** Get all designs */
  async getAll(): Promise<ShipDesign[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, name, hull_size, components, owner_id
       FROM ship_designs`
    );
    return rows.map(parseDesign);
  },

  /** Get default designs from the static config table (no owner_id) */
  async getDefaultDesigns(): Promise<{ name: string; hull_size: string; components: string[] }[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, name, hull_size, components FROM default_ship_designs`
    );
    return rows.map((row) => {
      const r = row as unknown as Record<string, unknown>;
      return {
        name: r.name as string,
        hull_size: r.hull_size as string,
        components:
          typeof r.components === 'string' ? JSON.parse(r.components) : (r.components as string[]),
      };
    });
  },

  /** Copy all default designs to a specific player */
  async copyDefaultsForPlayer(owner_id: number): Promise<void> {
    const defaults = await ShipDesignsRepo.getDefaultDesigns();
    const [hullConfigs, componentConfigs] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
    ]);
    const errors: string[] = [];
    for (const d of defaults) {
      const validation = validateShipDesign(
        d.hull_size,
        d.components,
        hullConfigs,
        componentConfigs
      );
      if (!validation.valid) {
        errors.push(`${d.name}: ${validation.errors.join(', ')}`);
      }
    }
    if (errors.length > 0) {
      throw new Error(`Invalid default ship designs:\n  ${errors.join('\n  ')}`);
    }
    for (const d of defaults) {
      await ShipDesignsRepo.create(d.name, d.hull_size, d.components, owner_id);
    }
  },

  /** Get all designs owned by a player */
  async getForPlayer(owner_id: number): Promise<ShipDesign[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, name, hull_size, components, owner_id
       FROM ship_designs WHERE owner_id = ?`,
      [owner_id]
    );
    return rows.map(parseDesign);
  },

  async getById(id: number): Promise<ShipDesign | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, name, hull_size, components, owner_id
       FROM ship_designs WHERE id = ?`,
      [id]
    );
    return rows[0] ? parseDesign(rows[0]) : null;
  },

  async create(
    name: string,
    hull_size: string,
    components: string[],
    owner_id: number
  ): Promise<ShipDesign> {
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO ship_designs (name, hull_size, components, owner_id)
       VALUES (?, ?, ?, ?)`,
      [name, hull_size, JSON.stringify(components), owner_id]
    );
    const design = await ShipDesignsRepo.getById(result.insertId);
    if (!design) throw new Error('Failed to retrieve created ship design');
    return design;
  },

  async deleteById(id: number, owner_id: number): Promise<void> {
    const [result] = await pool.execute<ResultSetHeader>(
      'DELETE FROM ship_designs WHERE id = ? AND owner_id = ?',
      [id, owner_id]
    );
    if (result.affectedRows === 0) {
      throw new Error('Design not found or cannot be deleted');
    }
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM ship_designs');
  },
};
