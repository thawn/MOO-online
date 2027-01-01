import type { RowDataPacket } from 'mysql2/promise';
import type {
  PlanetEnvironmentConfig,
  PlanetSizeConfig,
  PlanetSpecialBonus,
  PlanetSpecialConfig,
  StarTypeConfig,
} from '@mooo/shared';
import type { ShipHullSize, ShipComponent, ComponentEffects } from '@mooo/shared';
import { pool } from '../connection.js';
import { TechRepo } from './TechRepo.js';
import { PlayerTechsRepo } from './PlayerTechsRepo.js';
import type { StarTypesMap } from '../../galaxy/galaxyHelpers.js';
import { randomInt } from 'node:crypto';

type StarTypeRow = StarTypeConfig & RowDataPacket;

export const GAME_ID_CONFIG_KEY = 'runtime_game_id';

export const GameConfigRepo = {
  async getGameId(): Promise<number> {
    let id = await GameConfigRepo.getGameConfig(GAME_ID_CONFIG_KEY);
    if (id === null) {
      await pool.execute('INSERT IGNORE INTO game_config (config_key, value) VALUES (?, ?)', [
        GAME_ID_CONFIG_KEY,
        randomInt(0, 2 ** 48 - 1),
      ]);
      id = await GameConfigRepo.getGameConfig(GAME_ID_CONFIG_KEY);
    }
    if (id === null) throw new Error('Failed to initialize game identity');
    return id;
  },

  async getStarTypes(): Promise<StarTypesMap> {
    const [rows] = await pool.execute<StarTypeRow[]>(
      `SELECT type, prob, prob_old, prob_young, gdp_bonus, pop_growth_bonus,
              research_bonus, environment_bonus, size_bonus, description
        FROM star_types ORDER BY id`
    );
    return rows.reduce<StarTypesMap>((acc, row) => {
      acc[row.type] = row;
      return acc;
    }, {});
  },

  async getPlanetEnvironments(): Promise<PlanetEnvironmentConfig[]> {
    const [rows] = await pool.execute<Array<PlanetEnvironmentConfig & RowDataPacket>>(
      'SELECT environment, population_factor FROM planet_environments ORDER BY terraform_order, id'
    );
    return rows;
  },

  async getPlanetSizes(): Promise<PlanetSizeConfig[]> {
    const [rows] = await pool.execute<Array<PlanetSizeConfig & RowDataPacket>>(
      'SELECT size, population FROM planet_sizes ORDER BY id'
    );
    return rows;
  },

  async getPlanetSpecials(): Promise<PlanetSpecialConfig[]> {
    const rows = await GameConfigRepo.getPlanetSpecialRows();
    return rows as unknown as PlanetSpecialConfig[];
  },

  async getPlanetSpecialBonuses(): Promise<PlanetSpecialBonus[]> {
    const rows = await GameConfigRepo.getPlanetSpecialRows();
    return rows as unknown as PlanetSpecialBonus[];
  },

  async getPlanetSpecialRows(): Promise<Array<Record<string, unknown> & RowDataPacket>> {
    const [rows] = await pool.execute<Array<Record<string, unknown> & RowDataPacket>>(
      `SELECT special, bonus_factor, applied_to, prob_cutoff, description
        FROM planet_specials ORDER BY id`
    );
    return rows;
  },

  async getStarTypeConfigs(): Promise<StarTypeConfig[]> {
    const [rows] = await pool.execute<Array<StarTypeConfig & RowDataPacket>>(
      `SELECT type, prob, prob_old, prob_young, gdp_bonus, pop_growth_bonus,
              research_bonus, environment_bonus, size_bonus, description
        FROM star_types ORDER BY id`
    );
    return rows;
  },

  async listSpeciesNames(): Promise<string[]> {
    const [rows] = await pool.execute<Array<{ name: string } & RowDataPacket>>(
      'SELECT name FROM species ORDER BY id'
    );
    return rows.map((r) => r.name);
  },

  async getSpeciesFtlSpeeds(): Promise<Record<string, number>> {
    const [rows] = await pool.execute<Array<{ name: string; ftl_speed: number } & RowDataPacket>>(
      'SELECT name, ftl_speed FROM species ORDER BY id'
    );
    const result: Record<string, number> = {};
    for (const r of rows) {
      result[r.name] = r.ftl_speed;
    }
    return result;
  },

  async getHullSizes(): Promise<ShipHullSize[]> {
    const [rows] = await pool.execute<Array<ShipHullSize & RowDataPacket>>(
      'SELECT id, name, slots, base_cost, base_hp FROM ship_hull_sizes ORDER BY id'
    );
    return rows;
  },

  async getShipComponents(): Promise<ShipComponent[]> {
    type RawRow = Omit<ShipComponent, 'effects'> & { effects: string } & RowDataPacket;
    const [rows] = await pool.execute<RawRow[]>(
      'SELECT id, name, slot_cost, production_cost, min_hull_size, effects, tech_name FROM ship_components ORDER BY id'
    );
    return rows.map((r) => ({
      ...r,
      effects: JSON.parse(r.effects) as ComponentEffects,
    }));
  },

  async getGameConfig(key: string): Promise<number | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT value FROM game_config WHERE config_key = ?',
      [key]
    );
    const value = (rows[0] as Record<string, unknown> | undefined)?.value;
    return value === undefined || value === null ? null : Number(value);
  },

  async getSpeciesBaseValues(
    speciesName: string
  ): Promise<{ detectionRange: number; shipDetectionRange: number }> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT detection_range, ship_detection_range FROM species WHERE name = ?',
      [speciesName]
    );
    const row = rows[0] as Record<string, unknown> | undefined;
    return {
      detectionRange: (row?.detection_range as number) ?? 0.05,
      shipDetectionRange: (row?.ship_detection_range as number) ?? 0.01,
    };
  },

  /** Return ship components available to a player (excludes tech-gated ones they haven't researched) */
  async getShipComponentsForPlayer(playerId: number): Promise<ShipComponent[]> {
    const all = await GameConfigRepo.getShipComponents();
    const researchedTechIds = await PlayerTechsRepo.getPlayerTechs(playerId);
    const allTechs = await TechRepo.getAll();
    const researchedTechNames = allTechs
      .filter((t) => researchedTechIds.includes(t.id))
      .map((t) => t.name);
    return all.filter((c) => {
      if (c.tech_name === null || c.tech_name === undefined) return true;
      return researchedTechNames.includes(c.tech_name);
    });
  },
};
