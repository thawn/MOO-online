/**
 * Integration tests for StarsRepo, PlanetsRepo, and PlayersRepo.
 *
 * The mysql2 pool is replaced with an in-memory SQLite shim so no real DB is
 * needed.  Each test suite gets a fresh database via beforeEach.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';

// ------------------------------------------------------------------
// We need to mock the connection module BEFORE importing the repos.
// Vitest hoists vi.mock() calls, so this works even though createTestDb
// is called inside beforeEach — we re-assign pool.execute/getConnection
// on the same shared object.
// ------------------------------------------------------------------

// Shared mutable pool reference updated per test
let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

// Import repos AFTER mock is established
const { StarsRepo } = await import('../db/repositories/StarsRepo.js');
const { PlanetsRepo } = await import('../db/repositories/PlanetsRepo.js');
const { PlayersRepo } = await import('../db/repositories/PlayersRepo.js');

// ================================================================
// StarsRepo
// ================================================================

describe('StarsRepo', () => {
  beforeEach(() => {
    currentPool = createTestDb();
  });

  afterEach(() => {
    currentPool.close();
  });

  it('getAll returns empty array when no stars', async () => {
    const stars = await StarsRepo.getAll();
    expect(stars).toEqual([]);
  });

  it('insertMany inserts stars and returns them with IDs', async () => {
    const inserted = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Sol',
        x: 0.5,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
      {
        type: 'red',
        name: 'Proxima',
        x: 0.1,
        y: 0.9,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    expect(inserted).toHaveLength(2);
    expect(inserted[0].id).toBeGreaterThan(0);
    expect(inserted[0].name).toBe('Sol');
    expect(inserted[1].name).toBe('Proxima');
  });

  it('getAll returns all inserted stars', async () => {
    await StarsRepo.insertMany([
      {
        type: 'blue',
        name: 'Sirius',
        x: 0.3,
        y: 0.7,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const stars = await StarsRepo.getAll();
    expect(stars).toHaveLength(1);
    expect(stars[0].type).toBe('blue');
  });

  it('deleteAll removes every star', async () => {
    await StarsRepo.insertMany([
      {
        type: 'orange',
        name: 'Tau Ceti',
        x: 0.2,
        y: 0.4,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    await StarsRepo.deleteAll();
    expect(await StarsRepo.getAll()).toHaveLength(0);
  });

  it('insertMany with empty array returns empty array', async () => {
    const result = await StarsRepo.insertMany([]);
    expect(result).toEqual([]);
  });

  it('updateColumn changes the requested field', async () => {
    const [star] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'OldName',
        x: 0.1,
        y: 0.2,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const affected = await StarsRepo.updateColumn(star.id, 'name', 'NewName');
    expect(affected).toBe(1);
    const all = await StarsRepo.getAll();
    expect(all[0].name).toBe('NewName');
  });
});

// ================================================================
// PlanetsRepo
// ================================================================

describe('PlanetsRepo', () => {
  let starId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    // Insert a star to satisfy FK-like expectations
    const [star] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Sol',
        x: 0.5,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    starId = star.id;
  });

  afterEach(() => {
    currentPool.close();
  });

  it('getAll returns empty when no planets', async () => {
    expect(await PlanetsRepo.getAll()).toHaveLength(0);
  });

  it('insertMany inserts planets', async () => {
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Sol b',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
    ]);
    const all = await PlanetsRepo.getAll();
    expect(all).toHaveLength(1);
    expect(all[0].name).toBe('Sol b');
    expect(all[0].environment).toBe('terran');
  });

  it('getByOwner returns only owned planets', async () => {
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Sol b',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 20,
        troops: 0,
      },
      {
        star_id: starId,
        name: 'Sol c',
        environment: 'barren',
        size: 'small',
        special: 'none',
        max_pop: 4,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
    ]);
    const owned = await PlanetsRepo.getByOwner(1);
    expect(owned).toHaveLength(1);
    expect(owned[0].name).toBe('Sol b');
  });

  it('getNotOwnedBy returns unowned and other-player planets', async () => {
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Sol b',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 20,
        troops: 0,
      },
      {
        star_id: starId,
        name: 'Sol c',
        environment: 'barren',
        size: 'small',
        special: 'none',
        max_pop: 4,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
    ]);
    const explored = await PlanetsRepo.getNotOwnedBy(1);
    expect(explored).toHaveLength(1);
    expect(explored[0].name).toBe('Sol c');
  });

  it('getByStarId returns only planets for that star', async () => {
    const [star2] = await StarsRepo.insertMany([
      {
        type: 'red',
        name: 'Proxima',
        x: 0.1,
        y: 0.9,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Sol b',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
      {
        star_id: star2.id,
        name: 'Proxima b',
        environment: 'barren',
        size: 'small',
        special: 'none',
        max_pop: 4,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
    ]);
    const planets = await PlanetsRepo.getByStarId(starId);
    expect(planets).toHaveLength(1);
    expect(planets[0].name).toBe('Sol b');
  });

  it('deleteAll removes all planets', async () => {
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Sol b',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
    ]);
    await PlanetsRepo.deleteAll();
    expect(await PlanetsRepo.getAll()).toHaveLength(0);
  });

  it('update persists changed fields', async () => {
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Sol b',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 20,
        troops: 0,
      },
    ]);
    const [planet] = await PlanetsRepo.getAll();
    const updated = { ...planet, population: 7.5, industry: 55, pollution: 3 };
    const affected = await PlanetsRepo.update(updated);
    expect(affected).toBe(1);
    const [refreshed] = await PlanetsRepo.getAll();
    expect(refreshed.population).toBeCloseTo(7.5);
    expect(refreshed.industry).toBeCloseTo(55);
    expect(refreshed.pollution).toBeCloseTo(3);
  });

  it('updateMany persists changes for multiple planets atomically', async () => {
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Sol b',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 20,
        troops: 0,
      },
      {
        star_id: starId,
        name: 'Sol c',
        environment: 'arid',
        size: 'large',
        special: 'none',
        max_pop: 10.8,
        owner_id: 1,
        population: 3,
        industry: 30,
        troops: 0,
      },
    ]);
    const all = await PlanetsRepo.getAll();
    const updates = all.map((p) => ({ ...p, pollution: p.id * 2 }));
    await PlanetsRepo.updateMany(updates);
    const refreshed = await PlanetsRepo.getAll();
    for (const p of refreshed) {
      expect(p.pollution).toBeCloseTo(p.id * 2);
    }
  });

  it('updateColumn changes a single field', async () => {
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Sol b',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
    ]);
    const [p] = await PlanetsRepo.getAll();
    await PlanetsRepo.updateColumn(p.id, 'industryResources', 75);
    const [updated] = await PlanetsRepo.getAll();
    expect(updated.industryResources).toBe(75);
  });

  it('insertHomeworld creates a homeworld planet from species data', async () => {
    // Create a player first (just insert directly; PlayersRepo.createPlayers needs species)
    currentPool._db
      .prepare(
        `INSERT INTO players (name, color, species, homeworld_name, optimal_env,
         gdp, research, industry_per_capita, pop_growth, waste,
         additional_pop_cost, industry_cost, waste_cost, defense_cost)
       VALUES ('Player 1', '#d8e8f8', 'Human', 'Earth', 'terran',
         1, 1, 10, 0.07, 1, 200, 10, 0.5, 1000)`
      )
      .run();

    await PlanetsRepo.insertHomeworld(starId, 1, 'Human', 'Earth');
    const planets = await PlanetsRepo.getByStarId(starId);
    expect(planets).toHaveLength(1);
    const hw = planets[0];
    expect(hw.name).toBe('Earth');
    expect(hw.owner_id).toBe(1);
    expect(hw.environment).toBe('terran');
    expect(hw.population).toBeCloseTo(2);
    expect(hw.industry).toBeCloseTo(20);
  });

  it('updateHomeworld updates existing planet to homeworld settings', async () => {
    // Insert a plain planet, then promote it
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Sol b',
        environment: 'barren',
        size: 'small',
        special: 'none',
        max_pop: 4,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
    ]);
    const [p] = await PlanetsRepo.getAll();

    currentPool._db
      .prepare(
        `INSERT INTO players (name, color, species, homeworld_name, optimal_env,
         gdp, research, industry_per_capita, pop_growth, waste,
         additional_pop_cost, industry_cost, waste_cost, defense_cost)
       VALUES ('Player 1', '#d8e8f8', 'Human', 'Earth', 'terran',
         1, 1, 10, 0.07, 1, 200, 10, 0.5, 1000)`
      )
      .run();

    await PlanetsRepo.updateHomeworld(p.id, starId, 1, 'Human', 'Earth');
    const [updated] = await PlanetsRepo.getAll();
    expect(updated.name).toBe('Earth');
    expect(updated.owner_id).toBe(1);
    expect(updated.environment).toBe('terran');
    expect(updated.population).toBeCloseTo(2);
    expect(updated.industry).toBeCloseTo(20);
  });

  it('homeworld lookup uses exact species name and joined optimal environment', async () => {
    currentPool._db
      .prepare(
        `INSERT INTO species (name, optimal_env, planet_size) VALUES
         ('Oceanids', 'ocean', 'medium'),
         ('A_B', 'desert', 'medium'),
         ('AxB', 'ocean', 'medium')`
      )
      .run();

    await PlanetsRepo.insertHomeworld(starId, 1, 'Oceanids', 'Ocean Home');
    const [oceanHome] = await PlanetsRepo.getByStarId(starId);
    expect(oceanHome.environment).toBe('ocean');
    expect(oceanHome.max_pop).toBeCloseTo(8 * 1.1);

    await currentPool.execute('DELETE FROM planets');
    await PlanetsRepo.insertHomeworld(starId, 1, 'A_B', 'Wildcard Home');
    const [wildcardHome] = await PlanetsRepo.getByStarId(starId);
    expect(wildcardHome.environment).toBe('desert');
  });
});

// ================================================================
// PlayersRepo
// ================================================================

describe('PlayersRepo', () => {
  beforeEach(() => {
    currentPool = createTestDb();
  });

  afterEach(() => {
    currentPool.close();
  });

  it('getAll returns empty when no players', async () => {
    expect(await PlayersRepo.getAll()).toHaveLength(0);
  });

  it('createPlayers inserts N players derived from the first available species by default', async () => {
    const players = await PlayersRepo.createPlayers(2);
    expect(players).toHaveLength(2);
    expect(players[0].name).toBe('Player 1');
    expect(players[1].name).toBe('Player 2');
    expect(players[0].species).toBe('Human');
    expect(players[0].gdp).toBe(1);
    expect(players[0].pop_growth).toBeCloseTo(0.07);
    expect(players[0].ftl_speed).toBeGreaterThan(0);
    expect(players[0].max_ship_range).toBe(0.1);
  });

  it('createPlayers copies ftl_speed from species', async () => {
    currentPool._db.prepare(`UPDATE species SET ftl_speed = 0.1234 WHERE name = 'Human'`).run();
    const [player] = await PlayersRepo.createPlayers(1);
    expect(player.ftl_speed).toBeCloseTo(0.1234, 6);
  });

  it('createPlayers copies species economy stats', async () => {
    currentPool._db
      .prepare(`UPDATE species SET credits_per_gdp = 0.37, credits = 1450 WHERE name = 'Human'`)
      .run();
    const [player] = await PlayersRepo.createPlayers(1);
    expect(player.credits_per_gdp).toBeCloseTo(0.37, 6);
    expect(player.credits).toBe(1450);
  });

  it('createPlayers uses explicitly provided species names', async () => {
    currentPool._db
      .prepare(
        `INSERT OR IGNORE INTO species
           (name, homeworld_name, optimal_env,
            gdp, research, industry_per_capita, pop_growth, waste,
            industry_cost, additional_pop_cost, waste_cost, defense_cost,
            planet_size, planet_special, planet_start_pop, planet_start_industry)
         VALUES
           ('Klackon', 'Klak', 'arid',
            1.1, 0.8, 9, 0.09, 1.2, 10, 200, 0.5, 1000, 'small', 'none', 2, 20)`
      )
      .run();

    const players = await PlayersRepo.createPlayers(2, ['Human', 'Klackon']);
    expect(players[0].species).toBe('Human');
    expect(players[1].species).toBe('Klackon');
  });

  it('createPlayers clears previous players', async () => {
    await PlayersRepo.createPlayers(3);
    const players = await PlayersRepo.createPlayers(1);
    expect(players).toHaveLength(1);
  });

  it('getById returns the correct player', async () => {
    const [p] = await PlayersRepo.createPlayers(1);
    const found = await PlayersRepo.getById(p.id);
    expect(found).not.toBeNull();
    expect(found!.id).toBe(p.id);
    expect(found!.name).toBe('Player 1');
  });

  it('getById returns null for unknown id', async () => {
    expect(await PlayersRepo.getById(999)).toBeNull();
  });

  it('getOpponents returns all players except the given one', async () => {
    const players = await PlayersRepo.createPlayers(3);
    const opponents = await PlayersRepo.getOpponents(players[0].id);
    expect(opponents).toHaveLength(2);
    expect(opponents.map((o) => o.id)).not.toContain(players[0].id);
  });

  it('deleteAll removes all players', async () => {
    await PlayersRepo.createPlayers(2);
    await PlayersRepo.deleteAll();
    expect(await PlayersRepo.getAll()).toHaveLength(0);
  });

  it('getKnownDataFor returns player and opponents in correct shape', async () => {
    const players = await PlayersRepo.createPlayers(2);
    const result = await PlayersRepo.getKnownDataFor(players[0].id);
    expect(result.player[players[0].id]).toBeDefined();
    expect(result.opponents[players[1].id]).toBeDefined();
    expect(Object.keys(result.opponents)).not.toContain(String(players[0].id));
  });

  it('getKnownDataFor throws for unknown player', async () => {
    await expect(PlayersRepo.getKnownDataFor(999)).rejects.toThrow('Player 999 not found');
  });

  // ── Regression: species table must not accumulate duplicates ──────────────
  // When createSqlitePool is called against an existing DB file the seed runs
  // again (INSERT OR IGNORE).  Without a UNIQUE constraint on species.name the
  // INSERT would add a second "Human" row.  The INSERT…SELECT in createPlayers
  // then produces one player row *per matching species row*, so 2 calls to
  // createSqlitePool followed by createPlayers(2) would yield 4 players instead
  // of 2.  This test re-seeds the DB to simulate that scenario.
  it('createPlayers produces exactly numPlayers rows even if species has duplicate Human rows', async () => {
    // Manually insert a second Human row as if the UNIQUE constraint were absent
    // (simulates a DB that was seeded twice before the constraint was added).
    currentPool._db
      .prepare(
        `INSERT OR IGNORE INTO species
           (name, homeworld_name, optimal_env,
            gdp, research, industry_per_capita, pop_growth, waste,
            industry_cost, additional_pop_cost, waste_cost, defense_cost,
            planet_size, planet_special, planet_start_pop, planet_start_industry)
         VALUES
           ('Human', 'Earth', 'terran',
            1, 1, 10, 0.07, 1, 10, 200, 0.5, 1000, 'medium', 'none', 2, 20)`
      )
      .run();

    const players = await PlayersRepo.createPlayers(2);
    // Must be exactly 2 regardless of how many Human rows exist in species
    expect(players).toHaveLength(2);
    expect(await PlayersRepo.getAll()).toHaveLength(2);
  });

  // ── Regression: IDs must reset to 1 after deleteAll ──────────────────────
  // Without resetting sqlite_sequence, the second call to createPlayers would
  // yield players with IDs 3 and 4 instead of 1 and 2.  The client hard-codes
  // currentPlayer=1 on first load, so a shifted ID breaks the game entirely.
  it('createPlayers assigns id=1 to Player 1 on a fresh call even after a previous galaxy', async () => {
    await PlayersRepo.createPlayers(2); // first galaxy: ids 1, 2
    const players = await PlayersRepo.createPlayers(2); // second galaxy: should still be 1, 2
    expect(players[0].id).toBe(1);
    expect(players[1].id).toBe(2);
  });
});

// ================================================================
// SQLite JSON_ARRAY_APPEND translation regression
// ================================================================

describe('SQLite JSON_ARRAY_APPEND translation', () => {
  beforeEach(() => {
    currentPool = createTestDb();
  });

  afterEach(() => {
    currentPool.close();
  });

  it('JSON_ARRAY_APPEND appends a value without producing double WHERE', async () => {
    await PlayersRepo.createPlayers(1);
    const before = await PlayersRepo.getById(1);
    expect(before!.colonizable_env).not.toContain('toxic');

    // This SQL would produce "WHERE WHERE id = ?" if the whereClause
    // already containing "WHERE" gets prefixed with another "WHERE".
    await currentPool.execute(
      `UPDATE players SET colonizable_env = JSON_ARRAY_APPEND(colonizable_env, '$', ?) WHERE id = ?`,
      ['toxic', 1]
    );

    const after = await PlayersRepo.getById(1);
    expect(after!.colonizable_env).toContain('toxic');
  });

  it('JSON_ARRAY_APPEND does not duplicate existing values', async () => {
    await PlayersRepo.createPlayers(1);
    await currentPool.execute(
      `UPDATE players SET colonizable_env = JSON_ARRAY_APPEND(colonizable_env, '$', ?) WHERE id = ?`,
      ['barren', 1]
    );
    await currentPool.execute(
      `UPDATE players SET colonizable_env = JSON_ARRAY_APPEND(colonizable_env, '$', ?) WHERE id = ?`,
      ['barren', 1]
    );

    const after = await PlayersRepo.getById(1);
    const count = after!.colonizable_env.filter((e: string) => e === 'barren').length;
    expect(count).toBe(1);
  });
});
