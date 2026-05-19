import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import type { ShipBuildQueueItem, ShipDesign } from '@mooo/shared';

export const ShipBuildQueueRepo = {
  async getByPlanet(planet_id: number): Promise<ShipBuildQueueItem[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT q.id, q.planet_id, q.design_id, q.production_points_invested, q.position,
              d.name AS design_name, d.hull_size, d.components, d.owner_id AS design_owner_id,
              d.is_predefined
       FROM ship_build_queue q
       JOIN ship_designs d ON d.id = q.design_id
       WHERE q.planet_id = ?
       ORDER BY q.position`,
      [planet_id],
    );
    return rows.map(parseQueueItem);
  },

  async getByPlanets(planet_ids: number[]): Promise<ShipBuildQueueItem[]> {
    if (planet_ids.length === 0) return [];
    const placeholders = planet_ids.map(() => '?').join(', ');
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT q.id, q.planet_id, q.design_id, q.production_points_invested, q.position,
              d.name AS design_name, d.hull_size, d.components, d.owner_id AS design_owner_id,
              d.is_predefined
       FROM ship_build_queue q
       JOIN ship_designs d ON d.id = q.design_id
       WHERE q.planet_id IN (${placeholders})
       ORDER BY q.planet_id, q.position`,
      planet_ids,
    );
    return rows.map(parseQueueItem);
  },

  /**
   * Get all build queue items across all owned planets at a given star, ordered by position.
   * Items from different planets are interleaved in global position order.
   */
  async getByStar(star_id: number, owner_id: number): Promise<ShipBuildQueueItem[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT q.id, q.planet_id, q.design_id, q.production_points_invested, q.position,
              d.name AS design_name, d.hull_size, d.components, d.owner_id AS design_owner_id,
              d.is_predefined
       FROM ship_build_queue q
       JOIN ship_designs d ON d.id = q.design_id
       JOIN planets p ON p.id = q.planet_id
       WHERE p.star_id = ? AND p.owner_id = ?
       ORDER BY q.position, q.id`,
      [star_id, owner_id],
    );
    return rows.map(parseQueueItem);
  },

  async getById(id: number): Promise<ShipBuildQueueItem | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT q.id, q.planet_id, q.design_id, q.production_points_invested, q.position,
              d.name AS design_name, d.hull_size, d.components, d.owner_id AS design_owner_id,
              d.is_predefined
       FROM ship_build_queue q
       JOIN ship_designs d ON d.id = q.design_id
       WHERE q.id = ?`,
      [id],
    );
    return rows[0] ? parseQueueItem(rows[0]) : null;
  },

  async enqueue(planet_id: number, design_id: number): Promise<ShipBuildQueueItem> {
    // Get next position
    const [posRows] = await pool.execute<RowDataPacket[]>(
      'SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM ship_build_queue WHERE planet_id = ?',
      [planet_id],
    );
    const nextPos = (posRows[0] as Record<string, unknown>)['next_pos'] as number ?? 0;

    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO ship_build_queue (planet_id, design_id, production_points_invested, position)
       VALUES (?, ?, 0, ?)`,
      [planet_id, design_id, nextPos],
    );
    const item = await ShipBuildQueueRepo.getById(result.insertId);
    if (!item) throw new Error('Failed to retrieve created queue item');
    return item;
  },

  async updateInvested(id: number, production_points_invested: number): Promise<void> {
    await pool.execute(
      'UPDATE ship_build_queue SET production_points_invested = ? WHERE id = ?',
      [production_points_invested, id],
    );
  },

  async deleteById(id: number): Promise<void> {
    await pool.execute('DELETE FROM ship_build_queue WHERE id = ?', [id]);
  },

  /**
   * Set positions for a list of queue item ids in order.
   * Used after reorder or delete to compact positions.
   */
  async setPositions(orderedIds: number[]): Promise<void> {
    for (let i = 0; i < orderedIds.length; i++) {
      await pool.execute(
        'UPDATE ship_build_queue SET position = ? WHERE id = ?',
        [i, orderedIds[i]],
      );
    }
  },

  async deleteByPlanet(planet_id: number): Promise<void> {
    await pool.execute('DELETE FROM ship_build_queue WHERE planet_id = ?', [planet_id]);
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM ship_build_queue');
    await resetAutoIncrement('ship_build_queue');
  },
};

function parseQueueItem(row: RowDataPacket): ShipBuildQueueItem {
  const r = row as unknown as Record<string, unknown>;
  const design: ShipDesign = {
    id: r['design_id'] as number,
    name: r['design_name'] as string,
    hull_size: r['hull_size'] as string,
    components: typeof r['components'] === 'string' ? JSON.parse(r['components'] as string) : r['components'] as string[],
    owner_id: r['design_owner_id'] as number | null,
    is_predefined: r['is_predefined'] as number,
  };
  return {
    id: r['id'] as number,
    planet_id: r['planet_id'] as number,
    design_id: r['design_id'] as number,
    production_points_invested: r['production_points_invested'] as number,
    position: r['position'] as number,
    design,
  };
}
