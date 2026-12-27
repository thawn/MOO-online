import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { pool, resetAutoIncrement } from '../connection.js';
import { withTransaction, type PoolWithTransactions } from '../transaction.js';
import type { Planet } from '@mooo/shared';

export type PlanetInsert = Omit<
  Planet,
  | 'id'
  | 'defense'
  | 'pollution'
  | 'focus'
  | 'governor'
  | 'governor_defense_target'
  | 'lockedSliders'
  | 'shipResources'
  | 'defenseResources'
  | 'industryResources'
  | 'ecoResources'
  | 'researchResources'
  | 'terraform_progress'
  | 'terraform_count'
>;

const SELECT_COLS = `id, star_id, name, environment, size, special, max_pop, owner_id,
  industry, population, defense, troops, pollution, focus, governor, governor_defense_target, lockedSliders,
  shipResources, defenseResources, industryResources, ecoResources, researchResources,
  terraform_progress, terraform_count`;

const UPDATE_PLANET_SQL = `UPDATE planets SET
  name=?, environment=?, size=?, special=?, max_pop=?,
  owner_id=?, industry=?, population=?, defense=?, troops=?, pollution=?,
  focus=?, governor=?, governor_defense_target=?, lockedSliders=?, shipResources=?, defenseResources=?, industryResources=?,
  ecoResources=?, researchResources=?, terraform_progress=?, terraform_count=?
  WHERE id=?`;

function planetUpdateParams(planet: Planet): any[] {
  return [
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
    planet.governor ?? 'inherit',
    planet.governor_defense_target ?? 1,
    planet.lockedSliders,
    planet.shipResources,
    planet.defenseResources,
    planet.industryResources,
    planet.ecoResources,
    planet.researchResources,
    planet.terraform_progress,
    planet.terraform_count,
    planet.id,
  ];
}

function mapPlanetRow(row: RowDataPacket): Planet {
  return row as unknown as Planet;
}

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
    const [rows] = await pool.execute<RowDataPacket[]>(`SELECT ${SELECT_COLS} FROM planets`);
    return rows.map(mapPlanetRow);
  },

  async getByOwner(owner_id: number): Promise<Planet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ${SELECT_COLS} FROM planets WHERE owner_id = ?`,
      [owner_id]
    );
    return rows.map(mapPlanetRow);
  },

  async getNotOwnedBy(owner_id: number): Promise<Planet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ${SELECT_COLS} FROM planets WHERE owner_id != ? OR owner_id IS NULL`,
      [owner_id]
    );
    return rows.map(mapPlanetRow);
  },

  async getByStarId(star_id: number): Promise<Planet[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ${SELECT_COLS} FROM planets WHERE star_id = ?`,
      [star_id]
    );
    return rows.map(mapPlanetRow);
  },

  async getById(id: number): Promise<Planet | null> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT ${SELECT_COLS} FROM planets WHERE id = ?`,
      [id]
    );
    return rows[0] ? mapPlanetRow(rows[0]) : null;
  },

  async deleteAll(): Promise<void> {
    await pool.execute('DELETE FROM planets');
    await resetAutoIncrement('planets');
  },

  async insertMany(planets: PlanetInsert[]): Promise<Planet[]> {
    if (planets.length === 0) return [];
    return withTransaction(pool as unknown as PoolWithTransactions, async () => {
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
        const created = await PlanetsRepo.getById(result.insertId);
        if (created) inserted.push(created);
      }
      return inserted;
    });
  },

  async update(planet: Planet): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      UPDATE_PLANET_SQL,
      planetUpdateParams(planet)
    );
    return result.affectedRows;
  },

  async updateMany(planets: Planet[]): Promise<void> {
    await withTransaction(pool as unknown as PoolWithTransactions, async () => {
      for (const p of planets) {
        await pool.execute(UPDATE_PLANET_SQL, planetUpdateParams(p));
      }
    });
  },

  async setDefenseForAllOwned(defense: number): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      'UPDATE planets SET defense = ? WHERE owner_id IS NOT NULL',
      [defense]
    );
    return result.affectedRows;
  },

  async updateColumn(id: number, col: string, value: string | number): Promise<number> {
    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE planets SET \`${col}\` = ? WHERE id = ?`,
      [value, id]
    );
    return result.affectedRows;
  },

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
