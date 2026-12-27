import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import type { Star } from '@mooo/shared';

export const StarsRepo = {
  async getAll(): Promise<Star[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, type, name, x, y, system_focus, governor, governor_defense_target, deployment_target_star_id, deployment_attack_targets, defend_only_owners FROM stars'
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
        'INSERT INTO stars (type, name, x, y, governor, defend_only_owners, deployment_attack_targets) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          star.type,
          star.name,
          star.x,
          star.y,
          star.governor ?? 'inherit',
          star.defend_only_owners ?? '',
          star.deployment_attack_targets ?? null,
        ]
      );
      inserted.push({
        id: result.insertId,
        ...star,
        system_focus: null,
        deployment_attack_targets: star.deployment_attack_targets ?? null,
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
};
