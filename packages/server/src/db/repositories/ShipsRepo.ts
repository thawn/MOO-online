import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import type { Ship } from '@mooo/shared';

function parseShip(row: RowDataPacket): Ship {
  const r = row as unknown as Ship;
  return {
    ...r,
    is_retreating: Boolean(r.is_retreating),
    is_stand_down: Boolean((r as any).is_stand_down ?? 0),
    is_blockading: Boolean((r as any).is_blockading ?? 0),
    dispatched_this_turn: Number((r as any).dispatched_this_turn ?? 0),
    location_type: r.location_type as Ship['location_type'],
    fleet_id: r.fleet_id ?? null,
    star_id: null,
  };
}

const SELECT_COLS = `id, name, owner_id, design_id,
                location_type, location_id, dest_star_id, transit_progress,
                origin_x, origin_y,
                hp, max_hp, is_retreating, is_stand_down, dispatched_this_turn, fleet_id, is_blockading`;

export const ShipsRepo = {
  async getAll(): Promise<Ship[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(`SELECT ${SELECT_COLS} FROM ships`);
    return rows.map(parseShip);
  },

  async getByOwner(owner_id: number): Promise<Ship[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ${SELECT_COLS} FROM ships WHERE owner_id = ?`,
      [owner_id]
    );
    return rows.map(parseShip);
  },

  async getNotOwnedBy(owner_id: number): Promise<Ship[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ${SELECT_COLS} FROM ships WHERE owner_id != ?`,
      [owner_id]
    );
    return rows.map(parseShip);
  },

  async getById(id: number): Promise<Ship | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ${SELECT_COLS} FROM ships WHERE id = ?`,
      [id]
    );
    return rows[0] ? parseShip(rows[0]) : null;
  },

  async insert(
    ship: Omit<Ship, 'id' | 'dispatched_this_turn' | 'is_blockading' | 'is_stand_down'> & {
      dispatched_this_turn?: number;
      is_blockading?: boolean;
      is_stand_down?: boolean;
    }
  ): Promise<Ship> {
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO ships (name, owner_id, design_id,
                          location_type, location_id, dest_star_id, transit_progress,
                          origin_x, origin_y,
                          hp, max_hp, is_retreating, is_stand_down, dispatched_this_turn, fleet_id, is_blockading)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ship.name,
        ship.owner_id,
        ship.design_id,
        ship.location_type,
        ship.location_id,
        ship.dest_star_id ?? null,
        ship.transit_progress,
        ship.origin_x ?? null,
        ship.origin_y ?? null,
        ship.hp,
        ship.max_hp,
        ship.is_retreating ? 1 : 0,
        ship.is_stand_down ? 1 : 0,
        ship.dispatched_this_turn ?? 0,
        ship.fleet_id ?? null,
        ship.is_blockading ? 1 : 0,
      ]
    );
    const created = await ShipsRepo.getById(result.insertId);
    if (!created) throw new Error('Failed to retrieve created ship');
    return created;
  },

  async update(ship: Ship): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE ships SET
        owner_id = ?, name = ?, design_id = ?, location_type = ?, location_id = ?, dest_star_id = ?,
        transit_progress = ?, origin_x = ?, origin_y = ?,
        hp = ?, max_hp = ?, is_retreating = ?, is_stand_down = ?, dispatched_this_turn = ?, fleet_id = ?,
        is_blockading = ?
       WHERE id = ?`,
      [
        ship.owner_id,
        ship.name,
        ship.design_id,
        ship.location_type,
        ship.location_id,
        ship.dest_star_id ?? null,
        ship.transit_progress,
        ship.origin_x ?? null,
        ship.origin_y ?? null,
        ship.hp,
        ship.max_hp,
        ship.is_retreating ? 1 : 0,
        ship.is_stand_down ? 1 : 0,
        ship.dispatched_this_turn ?? 0,
        ship.fleet_id ?? null,
        ship.is_blockading ? 1 : 0,
        ship.id,
      ]
    );
    return result.affectedRows;
  },

  async updateMany(ships: Ship[]): Promise<void> {
    for (const ship of ships) {
      await ShipsRepo.update(ship);
    }
  },

  async updateColumn(id: number, col: string, value: string | number | boolean): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE ships SET \`${col}\` = ? WHERE id = ?`,
      [value, id]
    );
    return result.affectedRows;
  },

  async updateColumnForOwner(
    id: number,
    ownerId: number,
    col: string,
    value: string | number | boolean
  ): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE ships SET \`${col}\` = ? WHERE id = ? AND owner_id = ?`,
      [value, id, ownerId]
    );
    return result.affectedRows;
  },

  async deleteById(id: number): Promise<void> {
    await pool.execute('DELETE FROM ships WHERE id = ?', [id]);
  },

  async deleteMany(ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    for (const id of ids) {
      await pool.execute('DELETE FROM ships WHERE id = ?', [id]);
    }
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM ships');
    await resetAutoIncrement('ships');
  },

  /** Reset dispatched_this_turn = 0 for all ships (called at start of next turn). */
  async clearDispatchedFlags(): Promise<void> {
    await pool.execute('UPDATE ships SET dispatched_this_turn = 0');
  },

  /**
   * Cancel a dispatched ship: return it to the origin star.
   * The ship's location_id while in transit is the origin star_id (set by startFTLTransit).
   * Only allowed when dispatched_this_turn = 1 and ship belongs to owner.
   * Returns true if updated, false if ship not found / not cancellable.
   */
  async cancelDispatched(shipId: number, ownerId: number): Promise<boolean> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE ships
         SET location_type = 'star', dest_star_id = NULL,
             transit_progress = 0, dispatched_this_turn = 0
       WHERE id = ? AND owner_id = ? AND dispatched_this_turn = 1`,
      [shipId, ownerId]
    );
    return result.affectedRows > 0;
  },

  /** Assign multiple ships to the same fleet. */
  async assignFleet(shipIds: number[], fleetId: number): Promise<void> {
    if (shipIds.length === 0) return;
    const placeholders = shipIds.map(() => '?').join(',');
    await pool.execute(`UPDATE ships SET fleet_id = ? WHERE id IN (${placeholders})`, [
      fleetId,
      ...shipIds,
    ]);
  },

  /** Remove a single ship from its fleet. */
  async unassignFleet(shipId: number): Promise<void> {
    await pool.execute('UPDATE ships SET fleet_id = NULL WHERE id = ?', [shipId]);
  },

  /** Remove all ships from a fleet (sets fleet_id to NULL). */
  async unassignFleetMany(fleetId: number): Promise<void> {
    await pool.execute('UPDATE ships SET fleet_id = NULL WHERE fleet_id = ?', [fleetId]);
  },

  /** Get all ships belonging to a fleet. */
  async getByFleetId(fleetId: number): Promise<Ship[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ${SELECT_COLS} FROM ships WHERE fleet_id = ?`,
      [fleetId]
    );
    return rows.map(parseShip);
  },

  /**
   * Set is_blockading for all armed ships owned by ownerId at the given star.
   * Only ships at the star (location_type='star', location_id=starId) are affected.
   * Returns the number of rows updated.
   */
  async setBlockadingAtStar(starId: number, ownerId: number, active: boolean): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE ships SET is_blockading = ?
       WHERE owner_id = ? AND location_type = 'star' AND location_id = ?`,
      [active ? 1 : 0, ownerId, starId]
    );
    return result.affectedRows;
  },

  /** Clear is_blockading for all ships currently in transit (safety cleanup each turn). */
  async clearBlockadingForTransit(): Promise<void> {
    await pool.execute(`UPDATE ships SET is_blockading = 0 WHERE location_type = 'transit'`);
  },

  /**
   * Set is_stand_down for all armed ships owned by ownerId at the given star.
   * Only ships at the star (location_type='star', location_id=starId) are affected.
   * Returns the number of rows updated.
   */
  async setStandDownAtStar(starId: number, ownerId: number, active: boolean): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE ships SET is_stand_down = ?
       WHERE owner_id = ? AND location_type = 'star' AND location_id = ?`,
      [active ? 1 : 0, ownerId, starId]
    );
    return result.affectedRows;
  },

  /** Clear is_stand_down for all ships currently in transit (safety cleanup each turn). */
  async clearStandDownForTransit(): Promise<void> {
    await pool.execute(`UPDATE ships SET is_stand_down = 0 WHERE location_type = 'transit'`);
  },
};
