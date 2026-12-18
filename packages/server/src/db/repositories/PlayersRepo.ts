import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import crypto from 'node:crypto';
import { pool, resetAutoIncrement } from '../connection.js';
import { parseColonizableEnv } from '@mooo/shared';
import type { Player, PlayerPublic } from '@mooo/shared';

/**
 * matplotlib's Paired colormap (12 distinct colors).
 * Source: https://matplotlib.org/stable/users/explain/colors/colormaps.html
 */
const PAIRED_COLORS = [
  '#a6cee3',
  '#1f78b4',
  '#b2df8a',
  '#33a02c',
  '#fb9a99',
  '#e31a1c',
  '#fdbf6f',
  '#ff7f00',
  '#cab2d6',
  '#6a3d9a',
  '#ffff99',
  '#b15928',
];

/**
 * Generate a deterministic color from a username using matplotlib's Paired palette.
 * Maps player name deterministically to one of the 12 Paired colors.
 */
function userColor(username: string): string {
  const hash = crypto.createHash('md5').update(username).digest('hex');
  const index = parseInt(hash.slice(0, 2), 16) % PAIRED_COLORS.length;
  return PAIRED_COLORS[index];
}

export const PlayersRepo = {
  async getAll(): Promise<Player[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, name, color, species, homeworld_name, optimal_env,
                    gdp, research, research_per_capita, research_chance, industry_per_capita, pop_growth, waste,
                    additional_pop_cost, industry_cost, waste_cost, defense_cost, troop_factor, troop_attack, troop_regeneration,
                    detection_range, ship_detection_range, empire_focus, can_redirect_ships, can_intercept, ftl_speed, max_ship_range, colonizable_env, terraform_level, research_points, colony_multiplier, turn, status, surrender_chance, xeno_friendliness, credits, credits_per_gdp, trade_revenue_base, aggression_factor, war_threshold_pp
              FROM players`
    );
    return rows.map((row) => {
      const playerRow = row as Omit<Player, 'colonizable_env' | 'terraform_level'> & {
        colonizable_env: string;
        terraform_level: string | number;
      };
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
                    gdp, research, research_per_capita, research_chance, industry_per_capita, pop_growth, waste,
                    additional_pop_cost, industry_cost, waste_cost, defense_cost, troop_factor, troop_attack, troop_regeneration,
                    detection_range, ship_detection_range, empire_focus, can_redirect_ships, can_intercept, ftl_speed, max_ship_range, colonizable_env, terraform_level, research_points, colony_multiplier, turn, status, surrender_chance, xeno_friendliness, credits, credits_per_gdp, trade_revenue_base, aggression_factor, war_threshold_pp
              FROM players WHERE id = ?`,
      [id]
    );
    if (!rows[0]) return null;
    const playerRow = rows[0] as Omit<Player, 'colonizable_env' | 'terraform_level'> & {
      colonizable_env: string;
      terraform_level: string | number;
    };
    return {
      ...playerRow,
      colonizable_env: parseColonizableEnv(playerRow.colonizable_env),
      terraform_level: Number(playerRow.terraform_level),
    };
  },

  async getOpponents(playerId: number): Promise<PlayerPublic[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, color, species, troop_factor, troop_attack FROM players WHERE id != ?',
      [playerId]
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
      'SELECT name FROM species ORDER BY id'
    );
    const availableSpecies = speciesRows.map((row) =>
      String((row as Record<string, unknown>).name)
    );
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
              gdp, research, research_per_capita, research_chance, industry_per_capita, pop_growth, waste,
              additional_pop_cost, industry_cost, waste_cost, defense_cost, troop_factor, troop_attack, troop_regeneration,
              detection_range, ship_detection_range, ftl_speed, max_ship_range, colonizable_env,
              surrender_chance, xeno_friendliness, trade_revenue_base
             )
          SELECT ?, ?, name, homeworld_name, optimal_env,
              gdp, research, research_per_capita, research_chance, industry_per_capita, pop_growth, waste,
              additional_pop_cost, industry_cost, waste_cost, defense_cost, troop_factor, troop_attack, troop_regeneration,
              detection_range, ship_detection_range, ftl_speed, max_ship_range, colonizable_env,
              surrender_chance, xeno_friendliness, trade_revenue_base
              FROM species WHERE name = ? LIMIT 1`,
        [name, color, selectedSpecies]
      );
      if (result.affectedRows === 0) {
        throw new Error(`createPlayers: species '${selectedSpecies}' not found`);
      }
    }

    return PlayersRepo.getAll();
  },

  async updateColumnForOwner(
    id: number,
    ownerId: number,
    col: string,
    value: string | number
  ): Promise<number> {
    // Players can only update their own row; `id` and `ownerId` must match
    if (id !== ownerId) return 0;
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE players SET \`${col}\` = ? WHERE id = ?`,
      [value, id]
    );
    return result.affectedRows;
  },

  async adjustCredits(playerId: number, delta: number): Promise<number> {
    await pool.execute<ResultSetHeader>('UPDATE players SET credits = credits + ? WHERE id = ?', [
      delta,
      playerId,
    ]);
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT credits FROM players WHERE id = ?', [
      playerId,
    ]);
    if (!rows[0]) throw new Error(`Player ${playerId} not found`);
    return Number(rows[0].credits ?? 0);
  },

  async trySpendCredits(
    playerId: number,
    amount: number
  ): Promise<{ ok: boolean; credits: number }> {
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error(`Invalid credit amount: ${amount}`);
    }
    const [result] = await pool.execute<ResultSetHeader>(
      'UPDATE players SET credits = credits - ? WHERE id = ? AND credits >= ?',
      [amount, playerId, amount]
    );
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT credits FROM players WHERE id = ?', [
      playerId,
    ]);
    return {
      ok: result.affectedRows > 0,
      credits: Number(rows[0]?.credits ?? 0),
    };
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
