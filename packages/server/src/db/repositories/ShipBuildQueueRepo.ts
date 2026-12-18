import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import { withTransaction, type PoolWithTransactions } from '../transaction.js';
import { SHIP_UPKEEP_CONFIG } from '@mooo/shared';
import type { ShipBuildQueueItem, ShipDesign } from '@mooo/shared';

/** Design_id sentinel for a trade-goods queue item. */
const TRADE_GOODS_DESIGN_ID = 0;

export const ShipBuildQueueRepo = {
  async getByPlanet(planet_id: number): Promise<ShipBuildQueueItem[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT q.id, q.planet_id, q.design_id, q.production_points_invested, q.position,
              q.is_trade_goods, q.is_repeat, q.credits_allocated,
              d.name AS design_name, d.hull_size, d.components, d.owner_id AS design_owner_id
       FROM ship_build_queue q
       LEFT OUTER JOIN ship_designs d ON d.id = q.design_id
       WHERE q.planet_id = ?
       ORDER BY q.position`,
      [planet_id]
    );
    return rows.map(parseQueueItem);
  },

  async getByPlanets(planet_ids: number[]): Promise<ShipBuildQueueItem[]> {
    if (planet_ids.length === 0) return [];
    const placeholders = planet_ids.map(() => '?').join(', ');
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT q.id, q.planet_id, q.design_id, q.production_points_invested, q.position,
              q.is_trade_goods, q.is_repeat, q.credits_allocated,
              d.name AS design_name, d.hull_size, d.components, d.owner_id AS design_owner_id
       FROM ship_build_queue q
       LEFT OUTER JOIN ship_designs d ON d.id = q.design_id
       WHERE q.planet_id IN (${placeholders})
       ORDER BY q.planet_id, q.position`,
      planet_ids
    );
    return rows.map(parseQueueItem);
  },

  async getByStar(star_id: number, owner_id: number): Promise<ShipBuildQueueItem[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT q.id, q.planet_id, q.design_id, q.production_points_invested, q.position,
              q.is_trade_goods, q.is_repeat, q.credits_allocated,
              d.name AS design_name, d.hull_size, d.components, d.owner_id AS design_owner_id
       FROM ship_build_queue q
       LEFT OUTER JOIN ship_designs d ON d.id = q.design_id
       JOIN planets p ON p.id = q.planet_id
       WHERE p.star_id = ? AND p.owner_id = ?
       ORDER BY q.position, q.id`,
      [star_id, owner_id]
    );
    return rows.map(parseQueueItem);
  },

  async getById(id: number): Promise<ShipBuildQueueItem | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT q.id, q.planet_id, q.design_id, q.production_points_invested, q.position,
              q.is_trade_goods, q.is_repeat, q.credits_allocated,
              d.name AS design_name, d.hull_size, d.components, d.owner_id AS design_owner_id
       FROM ship_build_queue q
       LEFT OUTER JOIN ship_designs d ON d.id = q.design_id
       WHERE q.id = ?`,
      [id]
    );
    return rows[0] ? parseQueueItem(rows[0]) : null;
  },

  async enqueue(planet_id: number, design_id: number): Promise<ShipBuildQueueItem> {
    const [posRows] = await pool.execute<RowDataPacket[]>(
      'SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM ship_build_queue WHERE planet_id = ?',
      [planet_id]
    );
    const nextPos = ((posRows[0] as Record<string, unknown>)['next_pos'] as number) ?? 0;

    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO ship_build_queue (planet_id, design_id, production_points_invested, position)
       VALUES (?, ?, 0, ?)`,
      [planet_id, design_id, nextPos]
    );
    const item = await ShipBuildQueueRepo.getById(result.insertId);
    if (!item) throw new Error('Failed to retrieve created queue item');
    return item;
  },

  /** Enqueue trade goods at the given planet (one per star). */
  async enqueueTradeGoods(planet_id: number): Promise<ShipBuildQueueItem> {
    const [posRows] = await pool.execute<RowDataPacket[]>(
      'SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM ship_build_queue WHERE planet_id = ?',
      [planet_id]
    );
    const nextPos = ((posRows[0] as Record<string, unknown>)['next_pos'] as number) ?? 0;

    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO ship_build_queue (planet_id, design_id, production_points_invested, position, is_trade_goods)
       VALUES (?, ?, 0, ?, 1)`,
      [planet_id, TRADE_GOODS_DESIGN_ID, nextPos]
    );
    const item = await ShipBuildQueueRepo.getById(result.insertId);
    if (!item) throw new Error('Failed to retrieve created trade goods item');
    return item;
  },

  /** Check if a star system already has trade goods for this player. */
  async hasTradeGoods(star_id: number, owner_id: number): Promise<boolean> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT q.id FROM ship_build_queue q
       JOIN planets p ON p.id = q.planet_id
       WHERE p.star_id = ? AND p.owner_id = ? AND q.is_trade_goods = 1
       LIMIT 1`,
      [star_id, owner_id]
    );
    return rows.length > 0;
  },

  /**
   * Enqueue a repeat item at the end of the queue for a planet.
   * The repeat item will clone the design of whichever item comes before it.
   */
  async enqueueRepeat(planet_id: number): Promise<ShipBuildQueueItem> {
    const [posRows] = await pool.execute<RowDataPacket[]>(
      'SELECT COALESCE(MAX(position) + 1, 0) AS next_pos FROM ship_build_queue WHERE planet_id = ?',
      [planet_id]
    );
    const nextPos = ((posRows[0] as Record<string, unknown>)['next_pos'] as number) ?? 0;

    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO ship_build_queue (planet_id, design_id, production_points_invested, position, is_repeat)
       VALUES (?, ?, 0, ?, 1)`,
      [planet_id, TRADE_GOODS_DESIGN_ID, nextPos]
    );
    const item = await ShipBuildQueueRepo.getById(result.insertId);
    if (!item) throw new Error('Failed to retrieve created repeat item');
    return item;
  },

  /**
   * Enqueue a repeat-spawned item (copy of a design that was repeated).
   * @param production_points_invested excess PP carried over from the completed item (may be > 0).
   */
  async enqueueRepeatSpawn(
    planet_id: number,
    design_id: number,
    position: number,
    production_points_invested: number
  ): Promise<ShipBuildQueueItem> {
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO ship_build_queue (planet_id, design_id, production_points_invested, position)
        VALUES (?, ?, ?, ?)`,
      [planet_id, design_id, production_points_invested, position]
    );
    const item = await ShipBuildQueueRepo.getById(result.insertId);
    if (!item) throw new Error('Failed to retrieve created repeat spawn item');
    return item;
  },
  async updateInvested(id: number, production_points_invested: number): Promise<void> {
    await pool.execute('UPDATE ship_build_queue SET production_points_invested = ? WHERE id = ?', [
      production_points_invested,
      id,
    ]);
  },

  async updateCreditsAllocated(id: number, credits_allocated: number): Promise<void> {
    await pool.execute('UPDATE ship_build_queue SET credits_allocated = ? WHERE id = ?', [
      credits_allocated,
      id,
    ]);
  },

  /** Set credits_allocated for a queue item and immediately consume them as bonus PP. */
  async applyCreditsToQueueItem(id: number, credits: number): Promise<number> {
    // Returns the PP added from the credit conversion
    const ppFromCredits = credits * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO;
    await pool.execute(
      `UPDATE ship_build_queue
       SET production_points_invested = production_points_invested + ?,
           credits_allocated = credits_allocated + ?
       WHERE id = ?`,
      [ppFromCredits, credits, id]
    );
    return ppFromCredits;
  },

  async deleteById(id: number): Promise<void> {
    await pool.execute('DELETE FROM ship_build_queue WHERE id = ?', [id]);
  },

  async updatePosition(id: number, position: number): Promise<void> {
    await pool.execute('UPDATE ship_build_queue SET position = ? WHERE id = ?', [position, id]);
  },

  async setPositions(orderedIds: number[]): Promise<void> {
    await withTransaction(pool as unknown as PoolWithTransactions, async () => {
      for (let i = 0; i < orderedIds.length; i++) {
        await pool.execute('UPDATE ship_build_queue SET position = ? WHERE id = ?', [
          i,
          orderedIds[i],
        ]);
      }
    });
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
  const isTradeGoods = r['is_trade_goods'] === 1 || r['is_trade_goods'] === true;
  const isRepeat = r['is_repeat'] === 1 || r['is_repeat'] === true;

  let design: ShipDesign | undefined;
  if (!isTradeGoods && !isRepeat && r['design_name']) {
    design = {
      id: r['design_id'] as number,
      name: r['design_name'] as string,
      hull_size: r['hull_size'] as string,
      components:
        typeof r['components'] === 'string'
          ? JSON.parse(r['components'] as string)
          : (r['components'] as string[]),
      owner_id: Number(r['design_owner_id']),
    };
  }

  return {
    id: r['id'] as number,
    planet_id: r['planet_id'] as number,
    design_id: r['design_id'] as number,
    production_points_invested: r['production_points_invested'] as number,
    position: r['position'] as number,
    is_trade_goods: isTradeGoods ? 1 : 0,
    is_repeat: isRepeat ? 1 : 0,
    credits_allocated: (r['credits_allocated'] as number) ?? 0,
    design,
  };
}
