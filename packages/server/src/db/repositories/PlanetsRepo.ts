import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import type { Planet } from '@mooo/shared';

export type PlanetInsert = Omit<
  Planet,
  | 'id'
  | 'defense'
  | 'pollution'
  | 'focus'
  | 'lockedSliders'
  | 'shipResources'
  | 'defenseResources'
  | 'industryResources'
  | 'ecoResources'
  | 'researchResources'
  | 'terraform_progress'
  | 'terraform_count'
>;

interface HomeworldSpeciesData {
  optimal_env: string;
  planet_size: string;
  planet_special: string;
  planet_start_pop: number;
  planet_start_industry: number;
  max_pop: number;
}

async function getHomeworldSpeciesData(species: string): Promise<HomeworldSpeciesData> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT species.optimal_env, species.planet_size, species.planet_special,
            species.planet_start_pop, species.planet_start_industry,
            planet_sizes.population * planet_environments.population_factor AS max_pop
     FROM species
     JOIN planet_sizes ON planet_sizes.size = species.planet_size
     JOIN planet_environments ON planet_environments.environment = species.optimal_env
     WHERE species.name = ?
     LIMIT 1`,
    [species]
  );
  if (rows.length === 0) {
    throw new Error(`No homeworld species data found for '${species}'`);
  }
  const row = rows[0];
  return {
    optimal_env: String(row.optimal_env),
    planet_size: String(row.planet_size),
    planet_special: String(row.planet_special),
    planet_start_pop: Number(row.planet_start_pop),
    planet_start_industry: Number(row.planet_start_industry),
    max_pop: Number(row.max_pop),
  };
}

export const PlanetsRepo = {
  async getAll(): Promise<Planet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, star_id, name, environment, size, special, max_pop, owner_id,
               industry, population, defense, troops, pollution, focus, lockedSliders,
               shipResources, defenseResources, industryResources, ecoResources, researchResources,
               terraform_progress, terraform_count
        FROM planets`
    );
    return rows as Planet[];
  },

  async getByOwner(owner_id: number): Promise<Planet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, star_id, name, environment, size, special, max_pop, owner_id,
               industry, population, defense, troops, pollution, focus, lockedSliders,
               shipResources, defenseResources, industryResources, ecoResources, researchResources,
               terraform_progress, terraform_count
        FROM planets WHERE owner_id = ?`,
      [owner_id]
    );
    return rows as Planet[];
  },

  async getNotOwnedBy(owner_id: number): Promise<Planet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, star_id, name, environment, size, special, max_pop, owner_id,
               industry, population, defense, troops, pollution, focus, lockedSliders,
               shipResources, defenseResources, industryResources, ecoResources, researchResources,
               terraform_progress, terraform_count
        FROM planets WHERE owner_id != ? OR owner_id IS NULL`,
      [owner_id]
    );
    return rows as Planet[];
  },

  async getByStarId(star_id: number): Promise<Planet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, star_id, name, environment, size, special, max_pop, owner_id,
               industry, population, defense, troops, pollution, focus, lockedSliders,
               shipResources, defenseResources, industryResources, ecoResources, researchResources,
               terraform_progress, terraform_count
        FROM planets WHERE star_id = ?`,
      [star_id]
    );
    return rows as Planet[];
  },

  async getById(id: number): Promise<Planet | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, star_id, name, environment, size, special, max_pop, owner_id,
               industry, population, defense, troops, pollution, focus, lockedSliders,
               shipResources, defenseResources, industryResources, ecoResources, researchResources,
               terraform_progress, terraform_count
        FROM planets WHERE id = ?`,
      [id]
    );
    return (rows[0] as Planet | undefined) ?? null;
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM planets');
    await resetAutoIncrement('planets');
  },

  async insertMany(planets: PlanetInsert[]): Promise<Planet[]> {
    if (planets.length === 0) return [];
    const inserted: Planet[] = [];
    for (const p of planets) {
      const [result] = await pool.execute<ResultSetHeader>(
        `INSERT INTO planets (star_id, name, environment, size, special, max_pop, owner_id, population, industry)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          p.star_id,
          p.name,
          p.environment,
          p.size,
          p.special,
          p.max_pop,
          p.owner_id,
          p.population ?? 0,
          p.industry ?? 0,
        ]
      );
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT id, star_id, name, environment, size, special, max_pop, owner_id,
                industry, population, defense, troops, pollution, focus, lockedSliders,
                shipResources, defenseResources, industryResources, ecoResources, researchResources,
                terraform_progress, terraform_count
         FROM planets WHERE id = ?`,
        [result.insertId]
      );
      inserted.push(rows[0] as Planet);
    }
    return inserted;
  },

  async update(planet: Planet): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE planets SET
        name=?, environment=?, size=?, special=?, max_pop=?,
        owner_id=?, industry=?, population=?, defense=?, troops=?, pollution=?,
        focus=?, lockedSliders=?, shipResources=?, defenseResources=?, industryResources=?,
        ecoResources=?, researchResources=?, terraform_progress=?, terraform_count=?
       WHERE id=?`,
      [
        planet.name,
        planet.environment,
        planet.size,
        planet.special,
        planet.max_pop,
        planet.owner_id,
        planet.industry,
        planet.population,
        planet.defense,
        planet.troops,
        planet.pollution,
        planet.focus,
        planet.lockedSliders,
        planet.shipResources,
        planet.defenseResources,
        planet.industryResources,
        planet.ecoResources,
        planet.researchResources,
        planet.terraform_progress,
        planet.terraform_count,
        planet.id,
      ]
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
            owner_id=?, industry=?, population=?, defense=?, troops=?, pollution=?,
            focus=?, lockedSliders=?, shipResources=?, defenseResources=?, industryResources=?,
            ecoResources=?, researchResources=?, terraform_progress=?, terraform_count=?
           WHERE id=?`,
          [
            p.name,
            p.environment,
            p.size,
            p.special,
            p.max_pop,
            p.owner_id,
            p.industry,
            p.population,
            p.defense,
            p.troops,
            p.pollution,
            p.focus,
            p.lockedSliders,
            p.shipResources,
            p.defenseResources,
            p.industryResources,
            p.ecoResources,
            p.researchResources,
            p.terraform_progress,
            p.terraform_count,
            p.id,
          ]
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
      [value, id]
    );
    return result.affectedRows;
  },

  /** Update a column only if the planet is owned by the given player. Returns 0 if not owner. */
  async updateColumnForOwner(
    id: number,
    ownerId: number,
    col: string,
    value: string | number
  ): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE planets SET \`${col}\` = ? WHERE id = ? AND owner_id = ?`,
      [value, id, ownerId]
    );
    return result.affectedRows;
  },

  /** Update a homeworld planet in-place to match species/player stats */
  async updateHomeworld(
    planetId: number,
    starId: number,
    playerId: number,
    species: string,
    homeworldName: string
  ): Promise<void> {
    const s = await getHomeworldSpeciesData(species);
    await pool.execute(
      `UPDATE planets
       SET star_id = ?, name = ?, environment = ?, size = ?, special = ?,
           max_pop = ?, owner_id = ?, population = ?, industry = ?
       WHERE id = ?`,
      [
        starId,
        homeworldName,
        s.optimal_env,
        s.planet_size,
        s.planet_special,
        s.max_pop,
        playerId,
        s.planet_start_pop,
        s.planet_start_industry,
        planetId,
      ]
    );
  },

  /** Insert a new homeworld planet for a player (used when star has no planets) */
  async insertHomeworld(
    starId: number,
    playerId: number,
    species: string,
    homeworldName: string
  ): Promise<void> {
    const s = await getHomeworldSpeciesData(species);
    await pool.execute(
      `INSERT INTO planets (star_id, name, environment, size, special, max_pop, owner_id, population, industry)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        starId,
        homeworldName,
        s.optimal_env,
        s.planet_size,
        s.planet_special,
        s.max_pop,
        playerId,
        s.planet_start_pop,
        s.planet_start_industry,
      ]
    );
  },
};
