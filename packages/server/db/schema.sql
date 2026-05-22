DROP DATABASE IF EXISTS mooo;
CREATE DATABASE mooo;
CREATE USER 'mooo'@'%' IDENTIFIED BY 'mooo';
GRANT ALL PRIVILEGES ON mooo.* TO 'mooo'@'%';
USE mooo;

CREATE TABLE IF NOT EXISTS species (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT 'none',
  homeworld_name TEXT DEFAULT 'Earth',
  optimal_env TEXT NOT NULL DEFAULT 'terran',
  gdp DOUBLE NOT NULL DEFAULT 1,
  research DOUBLE NOT NULL DEFAULT 1,
  industry_per_capita DOUBLE NOT NULL DEFAULT 10,
  pop_growth DOUBLE NOT NULL DEFAULT 0.07,
  waste DOUBLE NOT NULL DEFAULT 1,
  industry_cost DOUBLE NOT NULL DEFAULT 10,
  additional_pop_cost DOUBLE NOT NULL DEFAULT 200,
  waste_cost DOUBLE NOT NULL DEFAULT 0.5,
  defense_cost DOUBLE NOT NULL DEFAULT 1000,
  planet_size TEXT NOT NULL DEFAULT 'medium',
  planet_special TEXT DEFAULT 'none',
  planet_start_pop DOUBLE NOT NULL DEFAULT 2,
  planet_start_industry DOUBLE NOT NULL DEFAULT 20,
  detection_range DOUBLE NOT NULL DEFAULT 0.05,
  ship_detection_range DOUBLE NOT NULL DEFAULT 0.01,
  ftl_speed DOUBLE NOT NULL DEFAULT 0.01,
  max_ship_range DOUBLE NOT NULL DEFAULT 0.1,
  colonizable_env TEXT NOT NULL DEFAULT '["desert","steppe","arid","ocean","terran","gaia"]'
);

CREATE TABLE IF NOT EXISTS players (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  species TEXT DEFAULT 'Human',
  homeworld_name TEXT DEFAULT 'Earth',
  optimal_env TEXT NOT NULL DEFAULT 'terran',
  gdp DOUBLE NOT NULL DEFAULT 1,
  research DOUBLE NOT NULL DEFAULT 1,
  industry_per_capita DOUBLE NOT NULL DEFAULT 10,
  pop_growth DOUBLE NOT NULL DEFAULT 0.07,
  waste DOUBLE NOT NULL DEFAULT 1,
  additional_pop_cost DOUBLE NOT NULL DEFAULT 200,
  industry_cost DOUBLE NOT NULL DEFAULT 10,
  waste_cost DOUBLE NOT NULL DEFAULT 0.5,
  defense_cost DOUBLE NOT NULL DEFAULT 1000,
  detection_range DOUBLE NOT NULL DEFAULT 0.05,
  ship_detection_range DOUBLE NOT NULL DEFAULT 0.01,
  ftl_speed DOUBLE NOT NULL DEFAULT 0.01,
  max_ship_range DOUBLE NOT NULL DEFAULT 0.1,
  empire_focus TEXT NOT NULL DEFAULT 'shipResources',
  can_redirect_ships INTEGER NOT NULL DEFAULT 0,
  colonizable_env TEXT NOT NULL DEFAULT '["desert","steppe","arid","ocean","terran","gaia"]'
);

CREATE TABLE IF NOT EXISTS tech (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT 'none',
  category TEXT NOT NULL DEFAULT 'computing',
  level INT NOT NULL DEFAULT 0,
  affects_table TEXT NOT NULL DEFAULT 'planets',
  affects_column TEXT NOT NULL DEFAULT 'industry',
  factor DOUBLE,
  effect TEXT,
  cost INT NOT NULL DEFAULT 10
);

-- stats column removed: planet stats are computed on the fly in packages/shared/src/game/planetStats.ts
CREATE TABLE IF NOT EXISTS planets (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  star_id INT NOT NULL,
  name TEXT,
  environment TEXT DEFAULT 'barren',
  size TEXT DEFAULT 'medium',
  special TEXT DEFAULT 'none',
  max_pop DOUBLE NOT NULL DEFAULT 0,
  owner_id INT,
  industry DOUBLE DEFAULT 0,
  population DOUBLE DEFAULT 0,
  defense DOUBLE DEFAULT 0,
  pollution DOUBLE DEFAULT 0,
  focus TEXT DEFAULT 'industryResources',
  lockedSliders TEXT DEFAULT '',
  shipResources DOUBLE DEFAULT 0,
  defenseResources DOUBLE DEFAULT 0,
  industryResources DOUBLE DEFAULT 50,
  ecoResources DOUBLE DEFAULT 50,
  researchResources DOUBLE DEFAULT 0
);

CREATE TABLE IF NOT EXISTS planet_sizes (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  size TEXT NOT NULL UNIQUE,
  population INT NOT NULL
);

CREATE TABLE IF NOT EXISTS planet_environments (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  environment TEXT NOT NULL UNIQUE,
  population_factor DOUBLE NOT NULL
);

CREATE TABLE IF NOT EXISTS planet_specials (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  special TEXT NOT NULL UNIQUE,
  bonus_factor DOUBLE NOT NULL,
  applied_to TEXT NOT NULL,
  prob_cutoff INT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS stars (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  type TEXT DEFAULT 'red',
  name TEXT,
  x DOUBLE NOT NULL,
  y DOUBLE NOT NULL
);

CREATE TABLE IF NOT EXISTS star_names (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS star_types (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  type TEXT NOT NULL UNIQUE,
  prob INT NOT NULL,
  prob_old INT NOT NULL,
  prob_young INT NOT NULL,
  industry_bonus INT NOT NULL,
  pop_growth_bonus INT NOT NULL,
  research_bonus INT NOT NULL,
  environment_bonus INT NOT NULL,
  size_bonus INT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);

-- ── Ship hull sizes (static config) ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ship_hull_sizes (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slots INT NOT NULL,
  base_cost INT NOT NULL,
  base_hp INT NOT NULL
);

-- ── Ship components (static config) ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ship_components (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slot_cost INT NOT NULL,
  production_cost INT NOT NULL,
  min_hull_size TEXT,
  effects TEXT NOT NULL DEFAULT '{}'
);

-- ── Ship designs (predefined + player custom) ─────────────────────────────────
-- components: JSON array of component names, e.g. '["ftl_drive","weapon_laser"]'
-- owner_id NULL = available to all players (predefined); non-null = player-custom
CREATE TABLE IF NOT EXISTS ship_designs (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL,
  hull_size TEXT NOT NULL,
  components TEXT NOT NULL DEFAULT '[]',
  is_predefined INT NOT NULL DEFAULT 1,
  owner_id INT,
  UNIQUE (name, is_predefined)
);

-- ── Ships (runtime) ───────────────────────────────────────────────────────────
-- location_type: 'star' | 'planet' | 'transit'
-- location_id: star_id when at star, planet_id when at planet, origin_star_id when in transit
-- transit_progress: 0.0–1.0; advances each turn during FTL travel
CREATE TABLE IF NOT EXISTS ships (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_id INT NOT NULL,
  design_id INT NOT NULL,
  name TEXT NOT NULL,
  location_type TEXT NOT NULL DEFAULT 'star',
  location_id INT NOT NULL,
  dest_star_id INT,
  transit_progress DOUBLE NOT NULL DEFAULT 0,
  hp INT NOT NULL,
  max_hp INT NOT NULL,
  is_retreating INT NOT NULL DEFAULT 0,
  dispatched_this_turn INT NOT NULL DEFAULT 0
);

-- ── Explored stars (runtime) ──────────────────────────────────────────────────
-- Records which stars each player has ever visited (explored).
-- Rows are only ever inserted, never deleted.
CREATE TABLE IF NOT EXISTS explored_stars (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  player_id INT NOT NULL,
  star_id INT NOT NULL,
  UNIQUE (player_id, star_id)
);

-- ── Ship build queue (runtime) ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ship_build_queue (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  planet_id INT NOT NULL,
  design_id INT NOT NULL,
  production_points_invested DOUBLE NOT NULL DEFAULT 0,
  position INT NOT NULL DEFAULT 0
);

-- ── Add detection columns to species and players ──────────────────────────────
INSERT IGNORE INTO species (name, description, homeworld_name, optimal_env, gdp, research, industry_per_capita, pop_growth, waste, industry_cost, additional_pop_cost, waste_cost, defense_cost, planet_size, planet_special, planet_start_pop, planet_start_industry, detection_range, ship_detection_range, ftl_speed, max_ship_range) VALUES
  ('Human', 'Good diplomats.', 'Earth', 'terran', 1, 1, 10, 0.07, 1, 10, 200, 0.5, 1000, 'medium', 'none', 2, 20, 0.05, 0.01, 0.01, 0.1);

INSERT IGNORE INTO planet_sizes (size, population) VALUES
  ('tiny', 6),
  ('small', 7),
  ('medium', 8),
  ('large', 9),
  ('huge', 10);

INSERT IGNORE INTO planet_environments (environment, population_factor) VALUES
  ('radiated', 0.1),
  ('toxic',    0.2),
  ('inferno',  0.3),
  ('dead',     0.4),
  ('tundra',   0.5),
  ('barren',   0.6),
  ('minimal',  0.7),
  ('desert',   0.8),
  ('steppe',   0.9),
  ('arid',     1.0),
  ('ocean',    1.1),
  ('terran',   1.2),
  ('gaia',     1.5);

INSERT IGNORE INTO planet_specials (special, bonus_factor, applied_to, prob_cutoff, description) VALUES
  ('none',          1,    'industry',   100, 'No special traits.'),
  ('ultra-poor',    0.33, 'industry',   3, 'Ultra-poor: Industry output reduced to 33%.'),
  ('poor',          0.66, 'industry',   6, 'Poor: Industry output reduced to 66%.'),
  ('rich',          2,    'industry',   93, 'Rich: Industry output doubled (+100%).'),
  ('ultra-rich',    3,    'industry',   96, 'Ultra-rich: Industry output tripled (+200%).'),
  ('artifacts',     2,    'research',   97, 'Artifacts: Research output doubled (+100%).'),
  ('orion',         4,    'research',   100, 'Orion: Research output quadrupled (+300%).'),
  ('hostile',       0.5,  'pop_growth', 6, 'Hostile: Population growth halved (-50%).'),
  ('fertile',       1.5,  'pop_growth', 97, 'Fertile: Population growth increased by 50%.'),
  ('gaia',          2,    'pop_growth', 100, 'Gaia: Population growth doubled (+100%).');

INSERT IGNORE INTO star_types (type, prob, prob_old, prob_young, industry_bonus, pop_growth_bonus, research_bonus, environment_bonus, size_bonus, description) VALUES
  ('red-dwarf', 28, 30, 15, -10,    5,   0,  -5, -10, 'Red dwarf: Common and stable. Planets tend to be smaller with harsher environments, but population growth is slightly favored.'),
  ('red',       25, 27, 20,  -5,    5,   0,   0,  -5, 'Red star: Very common. Slightly smaller planets with modestly harsher environments. Population growth is mildly favored.'),
  ('orange',    20, 22, 18,  -2,    7,   0,  10,   0, 'Orange star: Fairly common. Mild environment bonus, making favorable climates somewhat more likely. Population growth is moderately helped.'),
  ('yellow',    17, 17, 15,   0,   10,   5,  15,   5, 'Yellow star: Balanced bonuses — larger planets and favorable environments are somewhat more likely. Population and research are mildy boosted.'),
  ('white',     15, 10, 20,   5,    0,   0,   5,  10, 'White star: More common in young galaxies. Larger planets and slightly better environments are favored. Industry on planets receives a mild boost.'),
  ('blue',      10,  5, 15,  10,  -10,   0, -10,  15, 'Blue giant: Hot and young. Significantly larger planets with harsh environments. Industry is strong but population struggles.'),
  ('neutron',    3,  5,  2,  30, -100,  50, -40, -25, 'Neutron star: Rare and extreme. Massive industry and research bonuses, but population can barely survive. Very small planets with hostile environments.'),
  ('blackhole',  2,  4,  1,  50, -100,  80, -80, -50, 'Black hole: The rarest and most extreme. Huge industry and research potential, but life cannot endure — population growth is nearly impossible. Tiny planets with the harshest environments.');

INSERT IGNORE INTO star_names (name) VALUES
  ('Acamar'),('Achernar'),('Achird'),('Acrab'),('Acrux'),
  ('Acubens'),('Adhafera'),('Adhara'),('Adhil'),('Ain'),
  ('Ainalrami'),('Aladfar'),('Albaldah'),('Albali'),('Albireo'),
  ('Alchiba'),('Alcor'),('Alcyone'),('Aldebaran'),('Alderamin'),
  ('Aldhanab'),('Aldhibah'),('Aldulfin'),('Alfirk'),('Algedi'),
  ('Algenib'),('Algieba'),('Algol'),('Algorab'),('Alhena'),
  ('Alioth'),('Aljanah'),('Alkaid'),('Alkalurops'),('Alkaphrah'),
  ('Alkarab'),('Alkes'),('Almaaz'),('Almach'),('Alnair'),
  ('Alnasl'),('Alnilam'),('Alnitak'),('Alniyat'),('Alphard'),
  ('Alphecca'),('Alpheratz'),('Alrakis'),('Alrescha'),('Alsafi'),
  ('Alsciaukat'),('Alsephina'),('Alshain'),('Alshat'),('Altair'),
  ('Altais'),('Alterf'),('Aludra'),('Alula Australis'),('Alula Borealis'),
  ('Alya'),('Alzirr'),('Ancha'),('Angetenar'),('Ankaa'),
  ('Anser'),('Antares'),('Arcturus'),('Arkab Posterior'),('Arkab Prior'),
  ('Arneb'),('Ascella'),('Asellus Australis'),('Asellus Borealis'),('Aspidiske'),
  ('Asterope'),('Athebyne'),('Atik'),('Atlas'),('Atria'),
  ('Avior'),('Azelfafage'),('Azha'),('Barnard''s Star'),('Baten Kaitos'),
  ('Beemim'),('Beid'),('Bellatrix'),('Betelgeuse'),('Bharani'),
  ('Biham'),('Botein'),('Brachium'),('Canopus'),('Capella'),
  ('Caph'),('Castor'),('Castula'),('Cebalrai'),('Celaeno'),
  ('Cervantes'),('Chalawan'),('Chamukuy'),('Chara'),('Chertan'),
  ('Copernicus'),('Cor Caroli'),('Cujam'),('Cursa'),('Dabih'),
  ('Dalim'),('Deneb Algedi'),('Deneb'),('Denebola'),('Diadem'),
  ('Diphda'),('Dschubba'),('Dubhe'),('Dziban'),('Edasich'),
  ('Electra'),('Elnath'),('Eltanin'),('Enif'),('Errai'),
  ('Fafnir'),('Fang'),('Fomalhaut'),('Fulu'),('Furud'),
  ('Fuyue'),('Gacrux'),('Giausar'),('Gienah'),('Ginan'),
  ('Gomeisa'),('Grumium'),('Hadar'),('Haedus'),('Hamal'),
  ('Hassaleh'),('Hatysa'),('Helvetios'),('Homam'),('Iklil'),
  ('Intercrus'),('Izar'),('Jabbah'),('Jishui'),('Kaffaljidhma'),
  ('Kang'),('Kaus Australis'),('Kaus Borealis'),('Kaus Media'),('Keid'),
  ('Khambalia'),('Kitalpha'),('Kochab'),('Kornephoros'),('Kurhah'),
  ('Larawag'),('Lesath'),('Libertas'),('Lich'),('Lilii Borea'),
  ('Maasym'),('Mahasim'),('Maia'),('Marfik'),('Markab'),
  ('Markeb'),('Marsic'),('Matar'),('Mebsuta'),('Megrez'),
  ('Meissa'),('Mekbuda'),('Meleph'),('Menkalinan'),('Menkar'),
  ('Menkent'),('Menkib'),('Merak'),('Merga'),('Meridiana'),
  ('Merope'),('Mesarthim'),('Miaplacidus'),('Mimosa'),('Minchir'),
  ('Minelauva'),('Mintaka'),('Mira'),('Mirach'),('Miram'),
  ('Mirfak'),('Mirzam'),('Misam'),('Mizar'),('Mothallah'),
  ('Muliphein'),('Muphrid'),('Muscida'),('Musica'),('Naos'),
  ('Nashira'),('Nekkar'),('Nembus'),('Nihal'),('Nunki'),
  ('Nusakan'),('Ogma'),('Peacock'),('Phact'),('Phecda'),
  ('Pherkad'),('Pipirima'),('Pleione'),('Polaris Australis'),('Polaris'),
  ('Polis'),('Pollux'),('Porrima'),('Praecipua'),('Prima Hyadum'),
  ('Procyon'),('Propus'),('Proxima Centauri'),('Ran'),('Rasalas'),
  ('Rasalgethi'),('Rasalhague'),('Rastaban'),('Regulus'),('Revati'),
  ('Rigel'),('Rigil Kentaurus'),('Rotanev'),('Ruchbah'),('Rukbat'),
  ('Sabik'),('Saclateni'),('Sadachbia'),('Sadalbari'),('Sadalmelik'),
  ('Sadalsuud'),('Sadr'),('Saiph'),('Salm'),('Sargas'),
  ('Sarin'),('Sceptrum'),('Scheat'),('Schedar'),('Secunda Hyadum'),
  ('Segin'),('Seginus'),('Sham'),('Shaula'),('Sheliak'),
  ('Sheratan'),('Sirius'),('Situla'),('Skat'),('Spica'),
  ('Sualocin'),('Subra'),('Suhail'),('Sulafat'),('Syrma'),
  ('Tabit'),('Taiyangshou'),('Taiyi'),('Talitha'),('Tania Australis'),
  ('Tania Borealis'),('Tarazed'),('Taygeta'),('Tegmine'),('Tejat'),
  ('Terebellum'),('Theemin'),('Thuban'),('Tiaki'),('Tianguan'),
  ('Tianyi'),('Titawin'),('Tonatiuh'),('Torcular'),('Tureis'),
  ('Unukalhai'),('Unurgunite'),('Vega'),('Veritate'),('Vindemiatrix'),
  ('Wasat'),('Wazn'),('Wezen'),('Wurren'),('Xamidimura'),
  ('Xuange'),('Yed Posterior'),('Yed Prior'),('Yildun'),('Zaniah'),
  ('Zaurak'),('Zavijava'),('Zhang'),('Zibal'),('Zosma'),
  ('Zubenelgenubi'),('Zubenelhakrabi'),('Zubeneschamali');

INSERT IGNORE INTO ship_hull_sizes (name, slots, base_cost, base_hp) VALUES
  ('tiny',     2,   50,  10),
  ('small',    4,  100,  20),
  ('medium',   8,  200,  40),
  ('large',   16,  400,  80),
  ('huge',    32,  800, 160),
  ('gigantic', 64, 1600, 320);

-- effects stored as JSON object, e.g. {"attack":2} or {"hp_bonus":20}
INSERT IGNORE INTO ship_components (name, slot_cost, production_cost, min_hull_size, effects) VALUES
  ('ftl_drive',      2,  50, 'small',  '{"ftl":true}'),
  ('colony_base',    4, 150, 'small', '{"colonize":true,"pop":0.1,"factories":0.2}'),
  ('colony_pod',     2,  30, 'tiny',   '{"transport_pop":0.1}'),
  ('weapon_laser',   2,  40, NULL,     '{"attack":2}'),
  ('armor_plating',  2,  40, NULL,     '{"hp_bonus":20}');

-- Predefined ship designs (owner_id NULL = available to all)
INSERT IGNORE INTO ship_designs (name, hull_size, components, is_predefined, owner_id) VALUES
  ('Scout',           'small',    '["ftl_drive"]',                                         1, NULL),
  ('Colonist Transport', 'tiny', '["colony_pod"]',                            1, NULL),
  ('Interstellar Colonist Transport', 'small', '["ftl_drive","colony_pod"]',                            1, NULL),
  ('Destroyer',       'small',    '["ftl_drive","weapon_laser"]',                          1, NULL),
  ('Frigate',         'medium',   '["ftl_drive","weapon_laser","armor_plating"]',          1, NULL),
  ('Colony Ship',     'medium',   '["ftl_drive","colony_base"]',                           1, NULL),
  ('Colony Base',     'small',   '["colony_base"]',                                       1, NULL),
  ('Cruiser',         'large',    '["ftl_drive","weapon_laser","weapon_laser","armor_plating","armor_plating"]',                         1, NULL),
  ('Battleship',      'huge',     '["ftl_drive","weapon_laser","weapon_laser","weapon_laser","armor_plating","armor_plating","armor_plating"]', 1, NULL),
  ('Dreadnought',     'gigantic', '["ftl_drive","weapon_laser","weapon_laser","weapon_laser","weapon_laser","armor_plating","armor_plating","armor_plating","armor_plating"]', 1, NULL);

-- Keep predefined designs up to date on existing databases
UPDATE ship_designs SET hull_size = 'small', components = '["ftl_drive"]' WHERE name = 'Scout' AND is_predefined = 1;
