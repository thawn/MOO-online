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
  planet_start_industry DOUBLE NOT NULL DEFAULT 20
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
  defense_cost DOUBLE NOT NULL DEFAULT 1000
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
  prob_cutoff INT NOT NULL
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
  description TEXT NOT NULL
);

INSERT IGNORE INTO species (name, description, homeworld_name, optimal_env, gdp, research, industry_per_capita, pop_growth, waste, industry_cost, additional_pop_cost, waste_cost, defense_cost, planet_size, planet_special, planet_start_pop, planet_start_industry) VALUES
  ('Human', 'Good diplomats.', 'Earth', 'terran', 1, 1, 10, 0.07, 1, 10, 200, 0.5, 1000, 'medium', 'none', 2, 20);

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

INSERT IGNORE INTO planet_specials (special, bonus_factor, applied_to, prob_cutoff) VALUES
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

INSERT IGNORE INTO star_types (type, prob, prob_old, prob_young, industry_bonus, pop_growth_bonus, research_bonus, environment_bonus, size_bonus, description) VALUES
  ('red-dwarf', 28, 30, 15, -10,    5,   0,  -5, -10, 'Red dwarfs produce smaller planets in harsher environments. Industry resources are slightly rarer, while fertile planets appear a bit more frequently.'),
  ('red',       25, 27, 20,  -5,    5,   0,   0,  -5, 'Red stars form somewhat smaller planets. Industry resources are slightly less common, while fertile planets appear a bit more frequently.'),
  ('orange',    20, 22, 18,  -2,    7,   0,  10,   0, 'Orange stars yield better planet environments. Fertile and research resources are more common, though industry resources are slightly rarer.'),
  ('yellow',    17, 17, 15,   0,   10,   5,  15,   5, 'Yellow stars are among the most balanced. They form larger planets in better environments, with frequent fertile and research resources.'),
  ('white',     15, 10, 20,   5,    0,   0,   5,  10, 'White stars produce noticeably larger planets. Industry and research resources are more common here.'),
  ('blue',      10,  5, 15,  10,  -10,   0, -10,  15, 'Blue stars form the largest planets in the galaxy, with a high chance of industry resources. However, research and fertile planets are rarer.'),
  ('neutron',    3,  5,  2,  30, -100, -50, -40, -25, 'Neutron stars are extreme environments. Planets are tiny and harsh, but industry and research resources are highly concentrated. There is almost no chance of fertile planets.'),
  ('blackhole',  2,  4,  1,  50, -100, -80, -80, -50, 'Black holes are the most volatile star type. Planets are minuscule and lifeless, yet they offer the highest concentration of industry and research resources. Fertile planets are extremely rare.');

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
