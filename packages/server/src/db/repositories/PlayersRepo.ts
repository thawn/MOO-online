import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import crypto from 'node:crypto';
import { pool, resetAutoIncrement } from '../connection.js';
import {
  parseColonizableEnv,
  PLAYER_COLORS,
  isPlayerControlOption,
  type PlayerControlOption,
} from '@mooo/shared';
import type { Player, PlayerPublic } from '@mooo/shared';

/**
 * Generate a deterministic color from a username using matplotlib's Paired palette.
 * Maps player name deterministically to one of the 12 Paired colors.
 */
function userColor(username: string): string {
  const hash = crypto.createHash('md5').update(username).digest('hex');
  const index = parseInt(hash.slice(0, 2), 16) % PLAYER_COLORS.length;
  return PLAYER_COLORS[index];
}

const SELECT_COLS = `id, name, color, species, homeworld_name, optimal_env,
  gdp, research, research_per_capita, research_chance, industry_per_capita, pop_growth, waste,
  additional_pop_cost, industry_cost, waste_cost, defense_cost, troop_factor, troop_attack, troop_regeneration,
  detection_range, ship_detection_range, empire_focus, can_redirect_ships, can_intercept, warp_field_disruptor, deep_warp_bubble, ftl_speed, max_ship_range, colonizable_env, terraform_level, research_points, colony_multiplier, turn, status, surrender_chance, xeno_friendliness, credits, credits_per_gdp, trade_revenue_base, trade_revenue_factor, joint_research_factor, treaty_threshold_factor, diplomacy_enabled, governors_enabled, empire_governor, empire_governor_defense_target, aggression_factor, war_threshold_pp, ai_difficulty`;

function mapPlayerRow(row: RowDataPacket): Player {
  const playerRow = row as Omit<Player, 'colonizable_env' | 'terraform_level'> & {
    colonizable_env: string;
    terraform_level: string | number;
  };
  return {
    ...playerRow,
    colonizable_env: parseColonizableEnv(playerRow.colonizable_env),
    terraform_level: Number(playerRow.terraform_level),
  };
}

export const PlayersRepo = {
  async getAll(): Promise<Player[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(`SELECT ${SELECT_COLS} FROM players`);
    return rows.map(mapPlayerRow);
  },

  async getById(id: number): Promise<Player | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ${SELECT_COLS} FROM players WHERE id = ?`,
      [id]
    );
    return rows[0] ? mapPlayerRow(rows[0]) : null;
  },

  async getOpponents(playerId: number): Promise<PlayerPublic[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT id, name, color, species, status, troop_factor, troop_attack FROM players WHERE id != ?',
      [playerId]
    );
    return rows as PlayerPublic[];
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM players');
    await resetAutoIncrement('players');
  },

  async createPlayers(
    numPlayers: number,
    speciesNames?: string[],
    controls?: readonly PlayerControlOption[]
  ): Promise<Player[]> {
    await PlayersRepo.deleteAll();

    if (controls && controls.length !== numPlayers) {
      throw new Error(`createPlayers: controls must contain exactly ${numPlayers} entries`);
    }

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
      const control = controls?.[i] ?? (i === 0 ? 'human' : 'medium');
      if (!isPlayerControlOption(control)) {
        throw new Error(`createPlayers: invalid player control option '${control}'`);
      }
      const [result] = await pool.execute<ResultSetHeader>(
        `INSERT INTO players (
              name, color, species, homeworld_name, optimal_env,
              gdp, research, research_per_capita, research_chance, industry_per_capita, pop_growth, waste,
              additional_pop_cost, industry_cost, waste_cost, defense_cost, troop_factor, troop_attack, troop_regeneration,
              detection_range, ship_detection_range, ftl_speed, max_ship_range, colonizable_env,
              surrender_chance, xeno_friendliness, credits_per_gdp, trade_revenue_base, credits, ai_difficulty
             )
          SELECT ?, ?, name, homeworld_name, optimal_env,
              gdp, research, research_per_capita, research_chance, industry_per_capita, pop_growth, waste,
              additional_pop_cost, industry_cost, waste_cost, defense_cost, troop_factor, troop_attack, troop_regeneration,
              detection_range, ship_detection_range, ftl_speed, max_ship_range, colonizable_env,
              surrender_chance, xeno_friendliness, credits_per_gdp, trade_revenue_base, credits, ?
              FROM species WHERE name = ? LIMIT 1`,
        [name, color, control, selectedSpecies]
      );
      if (result.affectedRows === 0) {
        throw new Error(`createPlayers: species '${selectedSpecies}' not found`);
      }
    }

    return PlayersRepo.getAll();
  },

  async setAiDifficulty(playerId: number, difficulty: PlayerControlOption): Promise<void> {
    if (!isPlayerControlOption(difficulty)) {
      throw new Error(`Invalid player control option '${difficulty}'`);
    }
    await pool.execute('UPDATE players SET ai_difficulty = ? WHERE id = ?', [difficulty, playerId]);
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

  async addResearchPoints(playerId: number, amount: number): Promise<void> {
    await pool.execute('UPDATE players SET research_points = research_points + ? WHERE id = ?', [
      amount,
      playerId,
    ]);
  },

  async appendJsonColumn(playerId: number, column: string, value: string): Promise<void> {
    await pool.execute(
      `UPDATE players SET ${column} = JSON_ARRAY_APPEND(${column}, '$', ?) WHERE id = ?`,
      [value, playerId]
    );
  },

  async incrementTurnForAll(): Promise<void> {
    await pool.execute('UPDATE players SET turn = turn + 1');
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
