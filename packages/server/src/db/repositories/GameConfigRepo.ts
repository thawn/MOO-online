import type { RowDataPacket } from 'mysql2/promise';
import type { PlanetSpecialBonus } from '@mooo/shared';
import { pool } from '../connection.js';
import type {
  StarTypeData,
  StarTypesMap,
  PlanetEnvironmentData,
  PlanetSizeData,
  PlanetSpecialData,
} from '../../galaxy/galaxyHelpers.js';

type StarTypeRow = { type: string } & StarTypeData & RowDataPacket;

export const GameConfigRepo = {
  async getStarTypes(): Promise<StarTypesMap> {
    const [rows] = await pool.execute<StarTypeRow[]>(
      `SELECT type, prob, prob_old, prob_young, industry_bonus, pop_growth_bonus, research_bonus, environment_bonus, size_bonus, description
        FROM star_types`,
    );
    return rows.reduce<StarTypesMap>((acc, row) => {
      acc[row.type] = {
        prob: row.prob,
        prob_old: row.prob_old,
        prob_young: row.prob_young,
        industry_bonus: row.industry_bonus,
        pop_growth_bonus: row.pop_growth_bonus,
        research_bonus: row.research_bonus,
        environment_bonus: row.environment_bonus,
        size_bonus: row.size_bonus,
        description: row.description,
      };
      return acc;
    }, {});
  },

  async getPlanetEnvironments(): Promise<PlanetEnvironmentData[]> {
    const [rows] = await pool.execute<Array<PlanetEnvironmentData & RowDataPacket>>(
      'SELECT environment, population_factor FROM planet_environments ORDER BY id',
    );
    return rows;
  },

  async getPlanetSizes(): Promise<PlanetSizeData[]> {
    const [rows] = await pool.execute<Array<PlanetSizeData & RowDataPacket>>(
      'SELECT size, population FROM planet_sizes ORDER BY id',
    );
    return rows;
  },

  async getPlanetSpecials(): Promise<PlanetSpecialData[]> {
    const [rows] = await pool.execute<Array<PlanetSpecialData & RowDataPacket>>(
      'SELECT special, bonus_factor, applied_to, prob_cutoff FROM planet_specials',
    );
    return rows;
  },

  async getPlanetSpecialBonuses(): Promise<PlanetSpecialBonus[]> {
    const [rows] = await pool.execute<Array<PlanetSpecialBonus & RowDataPacket>>(
      `SELECT special, bonus_factor, applied_to
       FROM planet_specials
       WHERE special != 'none'`,
    );
    return rows;
  },

  async listSpeciesNames(): Promise<string[]> {
    const [rows] = await pool.execute<Array<{ name: string } & RowDataPacket>>(
      'SELECT name FROM species ORDER BY id',
    );
    return rows.map((r) => r.name);
  },
};
