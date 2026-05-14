import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool } from '../connection.js';
import type { Planet } from '@mooo/shared';

type PlanetInsert = Omit<Planet, 'id' | 'defense' | 'pollution' | 'focus' |
  'shipResources' | 'defenseResources' | 'industryResources' | 'ecoResources' | 'researchResources'>;

export const PlanetsRepo = {
  async getAll(): Promise<Planet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, star_id, name, environment, size, special, max_pop, owner_id,
              industry, population, defense, pollution, focus,
              shipResources, defenseResources, industryResources, ecoResources, researchResources
       FROM planets`,
    );
    return rows as Planet[];
  },

  async getByOwner(owner_id: number): Promise<Planet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, star_id, name, environment, size, special, max_pop, owner_id,
              industry, population, defense, pollution, focus,
              shipResources, defenseResources, industryResources, ecoResources, researchResources
       FROM planets WHERE owner_id = ?`,
      [owner_id],
    );
    return rows as Planet[];
  },

  async getNotOwnedBy(owner_id: number): Promise<Planet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, star_id, name, environment, size, special, max_pop, owner_id,
              industry, population, defense, pollution, focus,
              shipResources, defenseResources, industryResources, ecoResources, researchResources
       FROM planets WHERE owner_id != ? OR owner_id IS NULL`,
      [owner_id],
    );
    return rows as Planet[];
  },

  async getByStarId(star_id: number): Promise<Planet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, star_id, name, environment, size, special, max_pop, owner_id,
              industry, population, defense, pollution, focus,
              shipResources, defenseResources, industryResources, ecoResources, researchResources
       FROM planets WHERE star_id = ?`,
      [star_id],
    );
    return rows as Planet[];
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM planets');
  },

  async insertMany(planets: PlanetInsert[]): Promise<void> {
    if (planets.length === 0) return;
    for (const p of planets) {
      await pool.execute(
        `INSERT INTO planets (star_id, name, environment, size, special, max_pop, owner_id, population, industry)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [p.star_id, p.name, p.environment, p.size, p.special, p.max_pop, p.owner_id, p.population ?? 0, p.industry ?? 0],
      );
    }
  },

  async update(planet: Planet): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE planets SET
        name=?, environment=?, size=?, special=?, max_pop=?,
        owner_id=?, industry=?, population=?, defense=?, pollution=?,
        focus=?, shipResources=?, defenseResources=?, industryResources=?,
        ecoResources=?, researchResources=?
       WHERE id=?`,
      [
        planet.name, planet.environment, planet.size, planet.special, planet.max_pop,
        planet.owner_id, planet.industry, planet.population, planet.defense, planet.pollution,
        planet.focus, planet.shipResources, planet.defenseResources, planet.industryResources,
        planet.ecoResources, planet.researchResources,
        planet.id,
      ],
    );
    return result.affectedRows;
  },

  async updateMany(planets: Planet[]): Promise<void> {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const p of planets) {
        await conn.execute(
          `UPDATE planets SET
            name=?, environment=?, size=?, special=?, max_pop=?,
            owner_id=?, industry=?, population=?, defense=?, pollution=?,
            focus=?, shipResources=?, defenseResources=?, industryResources=?,
            ecoResources=?, researchResources=?
           WHERE id=?`,
          [
            p.name, p.environment, p.size, p.special, p.max_pop,
            p.owner_id, p.industry, p.population, p.defense, p.pollution,
            p.focus, p.shipResources, p.defenseResources, p.industryResources,
            p.ecoResources, p.researchResources,
            p.id,
          ],
        );
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  async updateColumn(id: number, col: string, value: string | number): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE planets SET \`${col}\` = ? WHERE id = ?`,
      [value, id],
    );
    return result.affectedRows;
  },

  /** Update a homeworld planet in-place to match species/player stats */
  async updateHomeworld(
    planetId: number,
    starId: number,
    playerId: number,
    species: string,
    homeworldName: string,
  ): Promise<void> {
    await pool.execute(
      `UPDATE planets
       JOIN (species, planet_sizes, planet_environments)
         ON (species.name LIKE ?
         AND planet_sizes.size LIKE species.planet_size
         AND planet_environments.id = 12)
       SET
         planets.star_id = ?,
         planets.name = ?,
         planets.environment = species.optimal_env,
         planets.size = species.planet_size,
         planets.special = species.planet_special,
         planets.max_pop = planet_sizes.population * planet_environments.population_factor,
         planets.owner_id = ?,
         planets.population = species.planet_start_pop,
         planets.industry = species.planet_start_industry
       WHERE planets.id = ?`,
      [species, starId, homeworldName, playerId, planetId],
    );
  },

  /** Insert a new homeworld planet for a player (used when star has no planets) */
  async insertHomeworld(starId: number, playerId: number, species: string, homeworldName: string): Promise<void> {
    await pool.execute(
      `INSERT INTO planets (star_id, name, environment, size, special, max_pop, owner_id, population, industry)
       SELECT ?, ?, species.optimal_env, species.planet_size, species.planet_special,
              planet_sizes.population * planet_environments.population_factor,
              ?, species.planet_start_pop, species.planet_start_industry
       FROM species, planet_sizes, planet_environments
       WHERE species.name LIKE ?
         AND planet_sizes.size LIKE species.planet_size
         AND planet_environments.id = 12`,
      [starId, homeworldName, playerId, species],
    );
  },
};
