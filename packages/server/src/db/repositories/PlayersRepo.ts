import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import crypto from 'node:crypto';
import { pool, resetAutoIncrement } from '../connection.js';
import { parseColonizableEnv } from '@mooo/shared';
import type { Player, PlayerPublic } from '@mooo/shared';

/**
 * Generate a deterministic pastel-ish color from a username.
 * Ported from PHP Players::usercolor().
 */
function userColor(username: string): string {
  const colorStep = 24;
  const range = 8 * colorStep;
  const factor = range / 256;
  const offset = 255 - range;

  const hash = crypto.createHash('md5').update(username).digest('hex').slice(0, 6);
  const colors: number[] = [];
  for (let i = 0; i < 3; i++) {
    let c = parseInt(hash.slice(i * 2, i * 2 + 2), 16);
    c = Math.floor((Math.floor(c * factor) + offset) / colorStep) * colorStep;
    colors.push(c);
  }
  return `#${colors.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

export const PlayersRepo = {
  async getAll(): Promise<Player[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
       `SELECT id, name, color, species, homeworld_name, optimal_env,
                 gdp, research, research_per_capita, industry_per_capita, pop_growth, waste,
                 additional_pop_cost, industry_cost, waste_cost, defense_cost,
                  detection_range, ship_detection_range, empire_focus, can_redirect_ships, can_intercept, ftl_speed, max_ship_range, colonizable_env, terraform_level, research_points, turn
           FROM players`,
    );
    return rows.map((row) => {
      const playerRow = row as Omit<Player, 'colonizable_env' | 'terraform_level'> & { colonizable_env: string; terraform_level: string | number };
      return {
        ...playerRow,
        colonizable_env: parseColonizableEnv(playerRow.colonizable_env),
        terraform_level: Number(playerRow.terraform_level),
      };
    });
  },

  async getById(id: number): Promise<Player | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
       `SELECT id, name, color, species, homeworld_name, optimal_env,
                 gdp, research, research_per_capita, industry_per_capita, pop_growth, waste,
                 additional_pop_cost, industry_cost, waste_cost, defense_cost,
                  detection_range, ship_detection_range, empire_focus, can_redirect_ships, can_intercept, ftl_speed, max_ship_range, colonizable_env, terraform_level, research_points, turn
           FROM players WHERE id = ?`,
      [id],
    );
    if (!rows[0]) return null;
    const playerRow = rows[0] as Omit<Player, 'colonizable_env' | 'terraform_level'> & { colonizable_env: string; terraform_level: string | number };
    return {
      ...playerRow,
      colonizable_env: parseColonizableEnv(playerRow.colonizable_env),
      terraform_level: Number(playerRow.terraform_level),
    };
  },

  async getOpponents(playerId: number): Promise<PlayerPublic[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, color, species FROM players WHERE id != ?',
      [playerId],
    );
    return rows as PlayerPublic[];
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM players');
    await resetAutoIncrement('players');
  },

  async createPlayers(numPlayers: number, speciesNames?: string[]): Promise<Player[]> {
    await PlayersRepo.deleteAll();

    const [speciesRows] = await pool.execute<RowDataPacket[]>(
      'SELECT name FROM species ORDER BY id',
    );
    const availableSpecies = speciesRows.map((row) => String((row as Record<string, unknown>).name));
    if (availableSpecies.length === 0) {
      throw new Error('createPlayers: no species found');
    }

    for (let i = 0; i < numPlayers; i++) {
      const name = `Player ${i + 1}`;
      const color = userColor(name);
      const selectedSpecies = speciesNames?.[i] ?? availableSpecies[0];
        const [result] = await pool.execute<ResultSetHeader>(
          `INSERT INTO players (
              name, color, species, homeworld_name, optimal_env,
              gdp, research, research_per_capita, industry_per_capita, pop_growth, waste,
              additional_pop_cost, industry_cost, waste_cost, defense_cost,
              detection_range, ship_detection_range, ftl_speed, max_ship_range, colonizable_env,
              surrender_chance, xeno_friendliness
             )
           SELECT ?, ?, name, homeworld_name, optimal_env,
               gdp, research, research_per_capita, industry_per_capita, pop_growth, waste,
               additional_pop_cost, industry_cost, waste_cost, defense_cost,
               detection_range, ship_detection_range, ftl_speed, max_ship_range, colonizable_env,
               surrender_chance, xeno_friendliness
              FROM species WHERE name LIKE ? LIMIT 1`,
        [name, color, selectedSpecies],
      );
      if (result.affectedRows === 0) {
        throw new Error(`createPlayers: species '${selectedSpecies}' not found`);
      }
    }

    return PlayersRepo.getAll();
  },

  async updateColumnForOwner(id: number, ownerId: number, col: string, value: string | number): Promise<number> {
    // Players can only update their own row; `id` and `ownerId` must match
    if (id !== ownerId) return 0;
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE players SET \`${col}\` = ? WHERE id = ?`,
      [value, id],
    );
    return result.affectedRows;
  },

  /** Returns player data shaped for the API: own full record + opponents public info */
  async getKnownDataFor(playerId: number): Promise<{
    player: Record<string, Player>;
    opponents: Record<string, PlayerPublic>;
  }> {
    const player = await PlayersRepo.getById(playerId);
    if (!player) throw new Error(`Player ${playerId} not found`);

    const opponents = await PlayersRepo.getOpponents(playerId);

    return {
      player: { [playerId]: player },
      opponents: Object.fromEntries(opponents.map((o) => [o.id, o])),
    };
  },
};
