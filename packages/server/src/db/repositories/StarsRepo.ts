import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import { parsePdAttackOrders, serializePdAttackOrders, type Star } from '@mooo/shared';

export const StarsRepo = {
  async getAll(): Promise<Star[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, type, name, x, y, system_focus, governor, governor_defense_target, deployment_target_star_id, deployment_attack_targets, defend_only_owners, pd_attack_targets FROM stars'
    );
    return rows as Star[];
  },

  /** Stars where the given player owns at least one planet. */
  async getByPlanetOwner(playerId: number): Promise<Star[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT DISTINCT s.id, s.type, s.name, s.x, s.y, s.system_focus, s.governor, s.governor_defense_target, s.deployment_target_star_id, s.deployment_attack_targets, s.defend_only_owners, s.pd_attack_targets FROM stars s JOIN planets p ON p.star_id = s.id WHERE p.owner_id = ?',
      [playerId]
    );
    return rows as Star[];
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM stars');
    await resetAutoIncrement('stars');
  },

  async insertMany(stars: Omit<Star, 'id'>[]): Promise<Star[]> {
    if (stars.length === 0) return [];
    const inserted: Star[] = [];
    for (const star of stars) {
      const [result] = await pool.execute<ResultSetHeader>(
        'INSERT INTO stars (type, name, x, y, governor, defend_only_owners, deployment_attack_targets, pd_attack_targets) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          star.type,
          star.name,
          star.x,
          star.y,
          star.governor ?? 'inherit',
          star.defend_only_owners ?? '',
          star.deployment_attack_targets ?? null,
          star.pd_attack_targets ?? '',
        ]
      );
      inserted.push({
        id: result.insertId,
        ...star,
        system_focus: null,
        deployment_attack_targets: star.deployment_attack_targets ?? null,
        pd_attack_targets: star.pd_attack_targets ?? '',
      });
    }
    return inserted;
  },

  async updateColumn(id: number, col: string, value: string | number | null): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE stars SET \`${col}\` = ? WHERE id = ?`,
      [value, id]
    );
    return result.affectedRows;
  },

  async toggleDefendOnlyOwner(starId: number, playerId: number, active: boolean): Promise<number> {
    const star = (await StarsRepo.getAll()).find((s) => s.id === starId);
    if (!star) return 0;
    const owners = star.defend_only_owners
      ? star.defend_only_owners.split(',').filter(Boolean)
      : [];
    if (active) {
      if (!owners.includes(String(playerId))) {
        owners.push(String(playerId));
      }
    } else {
      const idx = owners.indexOf(String(playerId));
      if (idx !== -1) owners.splice(idx, 1);
    }
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE stars SET defend_only_owners = ? WHERE id = ?`,
      [owners.join(','), starId]
    );
    return result.affectedRows;
  },

  async setPdAttackTargets(
    starId: number,
    ownerId: number,
    targets: number[] | null
  ): Promise<number> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT pd_attack_targets FROM stars WHERE id = ?',
      [starId]
    );
    if (rows.length === 0) return 0;
    const orders = parsePdAttackOrders(rows[0].pd_attack_targets as string | null);
    if (targets && targets.length > 0) {
      orders.set(ownerId, targets);
    } else {
      orders.delete(ownerId);
    }
    const [result] = await pool.execute<ResultSetHeader>(
      'UPDATE stars SET pd_attack_targets = ? WHERE id = ?',
      [serializePdAttackOrders(orders), starId]
    );
    return result.affectedRows;
  },

  async clearResolvedPdAttackTargets(): Promise<void> {
    await pool.execute(
      'UPDATE stars SET pd_attack_targets = ? WHERE pd_attack_targets IS NOT NULL AND pd_attack_targets != ?',
      ['', '']
    );
  },
};
