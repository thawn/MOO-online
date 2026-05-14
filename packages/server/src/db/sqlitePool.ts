/**
 * SQLite pool adapter for `@mooo/server`.
 *
 * Provides a `pool`-shaped object backed by `better-sqlite3` that implements
 * the same interface as the `mysql2/promise` pool used by the repositories.
 *
 * Supports two use-cases:
 *  - **Production / local dev:**  pass a file path → persistent `.db` file.
 *  - **Tests:**  pass `':memory:'` → in-memory database, no disk I/O.
 *
 * SQL compatibility notes
 * -----------------------
 * All queries in the repositories are standard SQL except one:
 *   `PlanetsRepo.updateHomeworld` uses a MySQL multi-table `UPDATE … JOIN`.
 * That query is detected by pattern and rewritten as a sequence of plain
 * SQLite statements.  Everything else runs unchanged after stripping MySQL
 * backtick quoting.
 */

import Database from 'better-sqlite3';

// ── Schema ──────────────────────────────────────────────────────────────────

/**
 * SQLite-compatible schema DDL.
 * Mirrors `packages/server/db/schema.sql` with MySQL-specific syntax removed.
 */
export const SQLITE_SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS species (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  name                TEXT    NOT NULL UNIQUE,
  description         TEXT    DEFAULT 'none',
  homeworld_name      TEXT    DEFAULT 'Earth',
  optimal_env         TEXT    NOT NULL DEFAULT 'terran',
  gdp                 REAL    NOT NULL DEFAULT 1,
  research            REAL    NOT NULL DEFAULT 1,
  industry_per_capita REAL    NOT NULL DEFAULT 10,
  pop_growth          REAL    NOT NULL DEFAULT 0.07,
  waste               REAL    NOT NULL DEFAULT 1,
  industry_cost       REAL    NOT NULL DEFAULT 10,
  additional_pop_cost REAL    NOT NULL DEFAULT 200,
  waste_cost          REAL    NOT NULL DEFAULT 0.5,
  defense_cost        REAL    NOT NULL DEFAULT 1000,
  planet_size         TEXT    NOT NULL DEFAULT 'medium',
  planet_special      TEXT    DEFAULT 'none',
  planet_start_pop    REAL    NOT NULL DEFAULT 2,
  planet_start_industry REAL  NOT NULL DEFAULT 20
);

CREATE TABLE IF NOT EXISTS players (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  name                TEXT    NOT NULL,
  color               TEXT    NOT NULL,
  species             TEXT    DEFAULT 'Human',
  homeworld_name      TEXT    DEFAULT 'Earth',
  optimal_env         TEXT    NOT NULL DEFAULT 'terran',
  gdp                 REAL    NOT NULL DEFAULT 1,
  research            REAL    NOT NULL DEFAULT 1,
  industry_per_capita REAL    NOT NULL DEFAULT 10,
  pop_growth          REAL    NOT NULL DEFAULT 0.07,
  waste               REAL    NOT NULL DEFAULT 1,
  additional_pop_cost REAL    NOT NULL DEFAULT 200,
  industry_cost       REAL    NOT NULL DEFAULT 10,
  waste_cost          REAL    NOT NULL DEFAULT 0.5,
  defense_cost        REAL    NOT NULL DEFAULT 1000
);

CREATE TABLE IF NOT EXISTS tech (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT    NOT NULL,
  description    TEXT    DEFAULT 'none',
  category       TEXT    NOT NULL DEFAULT 'computing',
  level          INTEGER NOT NULL DEFAULT 0,
  affects_table  TEXT    NOT NULL DEFAULT 'planets',
  affects_column TEXT    NOT NULL DEFAULT 'industry',
  factor         REAL,
  effect         TEXT,
  cost           INTEGER NOT NULL DEFAULT 10
);

CREATE TABLE IF NOT EXISTS planets (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  star_id          INTEGER NOT NULL,
  name             TEXT,
  environment      TEXT    DEFAULT 'barren',
  size             TEXT    DEFAULT 'medium',
  special          TEXT    DEFAULT 'none',
  max_pop          REAL    NOT NULL DEFAULT 0,
  owner_id         INTEGER,
  industry         REAL    DEFAULT 0,
  population       REAL    DEFAULT 0,
  defense          REAL    DEFAULT 0,
  pollution        REAL    DEFAULT 0,
  focus            TEXT    DEFAULT 'industryResources',
  lockedSliders    TEXT    DEFAULT '',
  shipResources    REAL    DEFAULT 0,
  defenseResources REAL    DEFAULT 0,
  industryResources REAL   DEFAULT 100,
  ecoResources     REAL    DEFAULT 0,
  researchResources REAL   DEFAULT 0
);

CREATE TABLE IF NOT EXISTS planet_sizes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  size       TEXT    UNIQUE NOT NULL,
  population INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS planet_environments (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  environment       TEXT UNIQUE NOT NULL,
  population_factor REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS planet_specials (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  special      TEXT  UNIQUE NOT NULL,
  bonus_factor REAL  NOT NULL,
  applied_to   TEXT  NOT NULL,
  prob_cutoff  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS stars (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT    DEFAULT 'red',
  name TEXT,
  x    REAL    NOT NULL,
  y    REAL    NOT NULL
);

CREATE TABLE IF NOT EXISTS star_names (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS star_types (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  type              TEXT    UNIQUE NOT NULL,
  prob              INTEGER NOT NULL,
  prob_old          INTEGER NOT NULL,
  prob_young        INTEGER NOT NULL,
  industry_bonus    INTEGER NOT NULL,
  pop_growth_bonus  INTEGER NOT NULL,
  research_bonus    INTEGER NOT NULL,
  environment_bonus INTEGER NOT NULL,
  size_bonus        INTEGER NOT NULL
);
`;

// ── Seed data ────────────────────────────────────────────────────────────────

const SEED_SQL = `
INSERT OR IGNORE INTO species (
  name, description, homeworld_name, optimal_env,
  gdp, research, industry_per_capita, pop_growth, waste,
  industry_cost, additional_pop_cost, waste_cost, defense_cost,
  planet_size, planet_special, planet_start_pop, planet_start_industry
) VALUES (
  'Human', 'Good diplomats.', 'Earth', 'terran',
  1, 1, 10, 0.07, 1,
  10, 200, 0.5, 1000,
  'medium', 'none', 2, 20
);

INSERT OR IGNORE INTO planet_sizes (size, population) VALUES
  ('tiny', 6), ('small', 7), ('medium', 8), ('large', 9), ('huge', 10);

INSERT OR IGNORE INTO planet_environments (environment, population_factor) VALUES
  ('radiated', 0.1), ('toxic', 0.2), ('inferno', 0.3), ('dead', 0.4),
  ('tundra', 0.5), ('barren', 0.6), ('minimal', 0.7), ('desert', 0.8),
  ('steppe', 0.9), ('arid', 1.0), ('ocean', 1.1), ('terran', 1.2), ('gaia', 1.5);

INSERT OR IGNORE INTO planet_specials (special, bonus_factor, applied_to, prob_cutoff) VALUES
  ('none',       1,    'industry',   100),
  ('ultra-poor', 0.33, 'industry',   3),
  ('poor',       0.66, 'industry',   6),
  ('rich',       2,    'industry',   93),
  ('ultra-rich', 3,    'industry',   96),
  ('artifacts',  2,    'research',   97),
  ('orion',      4,    'research',   100),
  ('hostile',    0.5,  'pop_growth', 6),
  ('fertile',    1.5,  'pop_growth', 97),
  ('gaia',       2,    'pop_growth', 100);

INSERT OR IGNORE INTO star_types
  (type, prob, prob_old, prob_young, industry_bonus, pop_growth_bonus, research_bonus, environment_bonus, size_bonus)
VALUES
  ('red-dwarf', 28, 30, 15, -10,  5,    0,   -5,  -10),
  ('red',       25, 27, 20,  -5,  5,    0,    0,   -5),
  ('orange',    20, 22, 18,  -2,  7,    0,   10,    0),
  ('yellow',    17, 17, 15,   0, 10,    5,   15,    5),
  ('white',     15, 10, 20,   5,  0,    0,    5,   10),
  ('blue',      10,  5, 15,  10, -10,   0,  -10,   15),
  ('neutron',    3,  5,  2,  30, -100, -50,  -40,  -25),
  ('blackhole',  2,  4,  1,  50, -100, -80,  -80,  -50);
`;

// Full IAU star name list (mirrors schema.sql INSERT INTO star_names)
const STAR_NAMES = [
  'Acamar','Achernar','Achird','Acrab','Acrux','Acubens','Adhafera','Adhara',
  'Adhil','Ain','Ainalrami','Aladfar','Albaldah','Albali','Albireo','Alchiba',
  'Alcor','Alcyone','Aldebaran','Alderamin','Aldhanab','Aldhibah','Aldulfin',
  'Alfirk','Algedi','Algenib','Algieba','Algol','Algorab','Alhena','Alioth',
  'Aljanah','Alkaid','Alkalurops','Alkaphrah','Alkarab','Alkes','Almaaz',
  'Almach','Alnair','Alnasl','Alnilam','Alnitak','Alniyat','Alphard',
  'Alphecca','Alpheratz','Alrakis','Alrescha','Alsafi','Alsciaukat',
  'Alsephina','Alshain','Alshat','Altair','Altais','Alterf','Aludra',
  'Alula Australis','Alula Borealis','Alya','Alzirr','Ancha','Angetenar',
  'Ankaa','Anser','Antares','Arcturus','Arkab Posterior','Arkab Prior',
  'Arneb','Ascella','Asellus Australis','Asellus Borealis','Aspidiske',
  'Asterope','Athebyne','Atik','Atlas','Atria','Avior','Azelfafage','Azha',
  "Barnard's Star",'Baten Kaitos','Beemim','Beid','Bellatrix','Betelgeuse',
  'Bharani','Biham','Botein','Brachium','Canopus','Capella','Caph','Castor',
  'Castula','Cebalrai','Celaeno','Cervantes','Chalawan','Chamukuy','Chara',
  'Chertan','Copernicus','Cor Caroli','Cujam','Cursa','Dabih','Dalim',
  'Deneb Algedi','Deneb','Denebola','Diadem','Diphda','Dschubba','Dubhe',
  'Dziban','Edasich','Electra','Elnath','Eltanin','Enif','Errai','Fafnir',
  'Fang','Fomalhaut','Fulu','Furud','Fuyue','Gacrux','Giausar','Gienah',
  'Ginan','Gomeisa','Grumium','Hadar','Haedus','Hamal','Hassaleh','Hatysa',
  'Helvetios','Homam','Iklil','Intercrus','Izar','Jabbah','Jishui',
  'Kaffaljidhma','Kang','Kaus Australis','Kaus Borealis','Kaus Media','Keid',
  'Khambalia','Kitalpha','Kochab','Kornephoros','Kurhah','Larawag','Lesath',
  'Libertas','Lich','Lilii Borea','Maasym','Mahasim','Maia','Marfik',
  'Markab','Markeb','Marsic','Matar','Mebsuta','Megrez','Meissa','Mekbuda',
  'Meleph','Menkalinan','Menkar','Menkent','Menkib','Merak','Merga',
  'Meridiana','Merope','Mesarthim','Miaplacidus','Mimosa','Minchir',
  'Minelauva','Mintaka','Mira','Mirach','Miram','Mirfak','Mirzam','Misam',
  'Mizar','Mothallah','Muliphein','Muphrid','Muscida','Musica','Naos',
  'Nashira','Nekkar','Nembus','Nihal','Nunki','Nusakan','Ogma','Peacock',
  'Phact','Phecda','Pherkad','Pipirima','Pleione','Polaris Australis',
  'Polaris','Polis','Pollux','Porrima','Praecipua','Prima Hyadum','Procyon',
  'Propus','Proxima Centauri','Ran','Rasalas','Rasalgethi','Rasalhague',
  'Rastaban','Regulus','Revati','Rigel','Rigil Kentaurus','Rotanev',
  'Ruchbah','Rukbat','Sabik','Saclateni','Sadachbia','Sadalbari','Sadalmelik',
  'Sadalsuud','Sadr','Saiph','Salm','Sargas','Sarin','Sceptrum','Scheat',
  'Schedar','Secunda Hyadum','Segin','Seginus','Sham','Shaula','Sheliak',
  'Sheratan','Sirius','Situla','Skat','Spica','Sualocin','Subra','Suhail',
  'Sulafat','Syrma','Tabit','Taiyangshou','Taiyi','Talitha','Tania Australis',
  'Tania Borealis','Tarazed','Taygeta','Tegmine','Tejat','Terebellum',
  'Theemin','Thuban','Tiaki','Tianguan','Tianyi','Titawin','Tonatiuh',
  'Torcular','Tureis','Unukalhai','Unurgunite','Vega','Veritate','Vindemiatrix',
  'Wasat','Wazn','Wezen','Wurren','Xamidimura','Xuange','Yed Posterior',
  'Yed Prior','Yildun','Zaniah','Zaurak','Zavijava','Zhang','Zibal','Zosma',
  'Zubenelgenubi','Zubenelhakrabi','Zubeneschamali',
];

// ── Type shims ───────────────────────────────────────────────────────────────

export interface SqliteResultSetHeader {
  insertId: number;
  affectedRows: number;
}

export type SqliteExecuteResult =
  | [Record<string, unknown>[], null]
  | [SqliteResultSetHeader, null];

export type SqlitePool = {
  execute: (sql: string, params?: unknown[]) => Promise<SqliteExecuteResult>;
  getConnection: () => Promise<{
    beginTransaction: () => Promise<void>;
    execute: (sql: string, params?: unknown[]) => Promise<SqliteExecuteResult>;
    commit: () => Promise<void>;
    rollback: () => Promise<void>;
    release: () => void;
  }>;
  /** The underlying better-sqlite3 instance (useful in tests). */
  _db: Database.Database;
};

// ── Pool factory ─────────────────────────────────────────────────────────────

/**
 * Create a SQLite-backed pool shim.
 *
 * @param filePath  Path to the `.db` file, or `':memory:'` for an in-memory DB.
 * @param seed      When `true` (default) insert static seed data (species,
 *                  planet_sizes, environments, star_names, etc.) using
 *                  `INSERT OR IGNORE` so re-opening an existing file is safe.
 */
export function createSqlitePool(
  filePath: string,
  seed = true,
): SqlitePool {
  const db = new Database(filePath);

  db.exec(SQLITE_SCHEMA);
  if (seed) {
    db.exec(SEED_SQL);
    const insertName = db.prepare('INSERT OR IGNORE INTO star_names (name) VALUES (?)');
    for (const name of STAR_NAMES) insertName.run(name);
  }

  // ── SQL translation ──────────────────────────────────────────────────────

  function runSql(sql: string, params: unknown[] = []): SqliteExecuteResult {
    // Strip MySQL backtick quoting — SQLite accepts bare identifiers
    const normalised = sql.replace(/`([^`]+)`/g, '$1');

    // Intercept the one MySQL-specific multi-table UPDATE … JOIN
    if (/UPDATE\s+planets\s+JOIN/i.test(normalised)) {
      return runUpdateHomeworld(params);
    }

    const stmt = db.prepare(normalised);
    if (stmt.reader) {
      return [stmt.all(...params) as Record<string, unknown>[], null];
    }
    const info = stmt.run(...params);
    return [
      { insertId: info.lastInsertRowid as number, affectedRows: info.changes },
      null,
    ];
  }

  /**
   * SQLite rewrite of PlanetsRepo.updateHomeworld's MySQL multi-table UPDATE.
   *
   * Original MySQL param order: [species, starId, homeworldName, playerId, planetId]
   */
  function runUpdateHomeworld(params: unknown[]): SqliteExecuteResult {
    const [species, starId, homeworldName, playerId, planetId] = params;

    const sp = db
      .prepare('SELECT * FROM species WHERE name LIKE ?')
      .get(species) as Record<string, unknown> | undefined;
    if (!sp) throw new Error(`Species '${species}' not found`);

    const sz = db
      .prepare('SELECT population FROM planet_sizes WHERE size LIKE ?')
      .get(sp['planet_size']) as { population: number } | undefined;
    if (!sz) throw new Error(`Planet size '${sp['planet_size']}' not found`);

    // id = 12 → terran row (population_factor 1.2), matching the MySQL query
    const env = db
      .prepare('SELECT population_factor FROM planet_environments WHERE id = 12')
      .get() as { population_factor: number } | undefined;
    if (!env) throw new Error('planet_environments row id=12 not found');

    const max_pop = sz.population * env.population_factor;

    const info = db.prepare(`
      UPDATE planets
      SET star_id   = ?,
          name      = ?,
          environment = ?,
          size      = ?,
          special   = ?,
          max_pop   = ?,
          owner_id  = ?,
          population = ?,
          industry  = ?
      WHERE id = ?
    `).run(
      starId, homeworldName,
      sp['optimal_env'], sp['planet_size'], sp['planet_special'],
      max_pop, playerId,
      sp['planet_start_pop'], sp['planet_start_industry'],
      planetId,
    );

    return [{ insertId: 0, affectedRows: info.changes }, null];
  }

  // ── Pool object ──────────────────────────────────────────────────────────

  return {
    _db: db,

    async execute(sql: string, params: unknown[] = []) {
      return runSql(sql, params);
    },

    async getConnection() {
      return {
        async beginTransaction() {},
        async execute(sql: string, params: unknown[] = []) {
          return runSql(sql, params);
        },
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };
}
