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
  research_per_capita DOUBLE NOT NULL DEFAULT 1,
  research_chance DOUBLE NOT NULL DEFAULT 0.2,
  industry_per_capita DOUBLE NOT NULL DEFAULT 10,
  pop_growth DOUBLE NOT NULL DEFAULT 0.07,
  waste DOUBLE NOT NULL DEFAULT 1,
  industry_cost DOUBLE NOT NULL DEFAULT 10,
  additional_pop_cost DOUBLE NOT NULL DEFAULT 200,
  waste_cost DOUBLE NOT NULL DEFAULT 0.5,
  defense_cost DOUBLE NOT NULL DEFAULT 500,
  troop_factor DOUBLE NOT NULL DEFAULT 0.5,
  troop_attack DOUBLE NOT NULL DEFAULT 1.0,
  troop_regeneration DOUBLE NOT NULL DEFAULT 0.1,
  planet_size TEXT NOT NULL DEFAULT 'medium',
  planet_special TEXT DEFAULT 'none',
  planet_start_pop DOUBLE NOT NULL DEFAULT 2,
  planet_start_industry DOUBLE NOT NULL DEFAULT 20,
  detection_range DOUBLE NOT NULL DEFAULT 0.05,
  ship_detection_range DOUBLE NOT NULL DEFAULT 0.01,
  ftl_speed DOUBLE NOT NULL DEFAULT 0.0125,
  max_ship_range DOUBLE NOT NULL DEFAULT 0.1,
  colonizable_env TEXT NOT NULL DEFAULT '["desert","steppe","arid","ocean","terran","gaia"]',
  surrender_chance DOUBLE NOT NULL DEFAULT 0.2,
  xeno_friendliness DOUBLE NOT NULL DEFAULT 1.0,
  credits_per_gdp DOUBLE NOT NULL DEFAULT 0.2,
  trade_revenue_base DOUBLE NOT NULL DEFAULT 0.5,
  credits DOUBLE NOT NULL DEFAULT 1000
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
  research_per_capita DOUBLE NOT NULL DEFAULT 1,
  research_chance DOUBLE NOT NULL DEFAULT 0.2,
  industry_per_capita DOUBLE NOT NULL DEFAULT 10,
  pop_growth DOUBLE NOT NULL DEFAULT 0.07,
  waste DOUBLE NOT NULL DEFAULT 1,
  additional_pop_cost DOUBLE NOT NULL DEFAULT 200,
  industry_cost DOUBLE NOT NULL DEFAULT 10,
  waste_cost DOUBLE NOT NULL DEFAULT 0.5,
  defense_cost DOUBLE NOT NULL DEFAULT 500,
  troop_factor DOUBLE NOT NULL DEFAULT 0.5,
  troop_attack DOUBLE NOT NULL DEFAULT 1.0,
  troop_regeneration DOUBLE NOT NULL DEFAULT 0.1,
  detection_range DOUBLE NOT NULL DEFAULT 0.05,
  ship_detection_range DOUBLE NOT NULL DEFAULT 0.01,
  ftl_speed DOUBLE NOT NULL DEFAULT 0.0125,
  max_ship_range DOUBLE NOT NULL DEFAULT 0.1,
  empire_focus TEXT NOT NULL DEFAULT 'shipResources',
  can_redirect_ships INTEGER NOT NULL DEFAULT 0,
  can_intercept INTEGER NOT NULL DEFAULT 0,
  warp_field_disruptor INTEGER NOT NULL DEFAULT 0,
  deep_warp_bubble INTEGER NOT NULL DEFAULT 0,
  colonizable_env TEXT NOT NULL DEFAULT '["desert","steppe","arid","ocean","terran","gaia"]',
  terraform_level INT NOT NULL DEFAULT 0,
  research_points DOUBLE NOT NULL DEFAULT 0,
  colony_multiplier DOUBLE NOT NULL DEFAULT 1,
   turn INT NOT NULL DEFAULT 0,
   status TEXT NOT NULL DEFAULT 'active',
   surrender_chance DOUBLE NOT NULL DEFAULT 0.2,
   xeno_friendliness DOUBLE NOT NULL DEFAULT 1.0,
   credits_per_gdp DOUBLE NOT NULL DEFAULT 0.2,
   trade_revenue_base DOUBLE NOT NULL DEFAULT 0.5,
   trade_revenue_factor DOUBLE NOT NULL DEFAULT 1,
   joint_research_factor DOUBLE NOT NULL DEFAULT 1,
   treaty_threshold_factor DOUBLE NOT NULL DEFAULT 1,
   diplomacy_enabled INTEGER NOT NULL DEFAULT 0,
   governors_enabled INTEGER NOT NULL DEFAULT 0,
   empire_governor TEXT NOT NULL DEFAULT 'none',
   empire_governor_defense_target INT NOT NULL DEFAULT 1,
   credits DOUBLE NOT NULL DEFAULT 1000,
   war_threshold_pp INTEGER NOT NULL DEFAULT 1000,
   aggression_factor REAL NOT NULL DEFAULT 1.0,
   ai_difficulty TEXT NOT NULL DEFAULT 'medium'
);

CREATE TABLE IF NOT EXISTS tech (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT 'none',
  category TEXT NOT NULL,
  level INT NOT NULL,
  cost INT NOT NULL DEFAULT 10,
  operation TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_column TEXT NOT NULL,
  target_value TEXT,
  effect TEXT NOT NULL DEFAULT '',
  UNIQUE (name, level, category)
);

-- ── Player tech ownership ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS player_techs (
  player_id INT NOT NULL,
  tech_id INT NOT NULL,
  PRIMARY KEY (player_id, tech_id)
);

-- ── Player research resource allocation ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS player_research_allocation (
  player_id INT NOT NULL PRIMARY KEY,
   industry_pct INT NOT NULL DEFAULT 20,
   research_pct INT NOT NULL DEFAULT 20,
   defense_pct INT NOT NULL DEFAULT 20,
   planetology_pct INT NOT NULL DEFAULT 20,
   propulsion_pct INT NOT NULL DEFAULT 20,
   sociology_pct INT NOT NULL DEFAULT 0,
   current_industry_tech_level INT NOT NULL DEFAULT 0,
   current_research_tech_level INT NOT NULL DEFAULT 0,
   current_defense_tech_level INT NOT NULL DEFAULT 0,
   current_planetology_tech_level INT NOT NULL DEFAULT 0,
   current_propulsion_tech_level INT NOT NULL DEFAULT 0,
   current_sociology_tech_level INT NOT NULL DEFAULT 0,
   industry_progress DOUBLE NOT NULL DEFAULT 0,
   research_progress DOUBLE NOT NULL DEFAULT 0,
   defense_progress DOUBLE NOT NULL DEFAULT 0,
   planetology_progress DOUBLE NOT NULL DEFAULT 0,
   propulsion_progress DOUBLE NOT NULL DEFAULT 0,
   sociology_progress DOUBLE NOT NULL DEFAULT 0,
  research_focus TEXT NOT NULL DEFAULT 'industry',
  locked_categories TEXT DEFAULT ''
);

-- ── Game configuration ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS game_config (
  config_key VARCHAR(64) NOT NULL PRIMARY KEY,
  value DOUBLE NOT NULL DEFAULT 0
);

INSERT IGNORE INTO game_config (config_key, value) VALUES
  ('galaxy_scale', 100),
  ('max_stars', 200),
  ('min_players', 2),
  ('max_combat_players', 8),
  ('min_avg_planets', 1),
  ('max_avg_planets', 10),
  ('min_stars_per_player', 5),
  ('terraform_base_cost', 200),
  ('terraform_step_cost', 200),
  ('terraform_pop_threshold', 0.8),
  ('terraform_base_pop', 8),
  ('treaty_cooldown_turns', 1),
  ('treaty_goodwill_turns', 5),
  ('treaty_sigmoid_steepness', 1.386),
  ('treaty_counter_target_probability', 0.95),
  ('treaty_counter_offer_threshold_offset', 2.124),
  ('trade_revenue_decay', 0.5),
  ('trade_revenue_minimum', 0.025),
  ('joint_research_base_bonus', 0.75),
  ('joint_research_decay', 0.5),
  ('joint_research_minimum_bonus', 0.05),
  ('colony_production_min_pop', 0.1),
  ('governor_research_pop_threshold', 0.6),
  ('warp_field_disruptor_slow_speed', 0.0125),
  ('warp_field_disruptor_radius', 0.025),
  ('warp_field_disruptor_min_defense', 1),
  ('planetary_defense_shield_slots', 1),
  ('ship_upkeep_base_rate', 0.05),
  ('ship_upkeep_multiplier_own', 0.5),
  ('ship_upkeep_multiplier_neutral', 1),
  ('ship_upkeep_multiplier_transit', 1.5),
  ('ship_upkeep_multiplier_opponent', 2),
  ('ship_upkeep_multiplier_blockading', 2),
  ('credit_ppcost_per_credit', 2),
  ('credit_to_pp_ratio', 0.5),
  ('ship_repair_cost_rate', 0.5),
  ('scrap_refund_rate', 0.2),
  ('ground_combat_defender_advantage', 1.25),
  ('ground_combat_defense_multiplier', 3),
  ('ground_combat_max_rounds', 15),
  ('ground_combat_roll_min', 0.5),
  ('ground_combat_roll_range', 1),
  ('default_troop_factor', 0.5),
  ('default_troop_attack', 1),
  ('population_growth_logistic_threshold', 0.8),
  ('population_growth_logistic_factor', 3),
  ('population_growth_logistic_flat_factor', 0.1),
  ('population_growth_over_max_decay_flat', 0.05),
  ('population_growth_over_max_decay_fraction', 0.5),
  ('min_population', 0.1),
  ('diplomacy_standing_min', -100),
  ('diplomacy_standing_max', 100),
  ('diplomacy_alert_threshold', -30),
  ('diplomacy_credit_standing_cap', 10),
  ('diplomacy_credit_standing_slope', 2),
  ('diplomacy_research_standing_slope', 2),
  ('diplomacy_tech_standing_fallback_divisor', 20),
  ('diplomacy_tech_standing_fallback_min', 2),
  ('diplomacy_trade_offer_base', 150),
  ('diplomacy_trade_offer_scale', 100),
  ('diplomacy_passive_decay_rate', 0.99),
  ('diplomacy_tribute_immediate_share', 0.3),
  ('diplomacy_tribute_break_multiplier', 2),
  ('diplomacy_planet_pop_value', 10),
  ('diplomacy_planet_unused_pop_factor', 0.2),
  ('diplomacy_probability_min', 0.01),
  ('diplomacy_probability_max', 0.99),
  ('diplomacy_joint_attack_bonus', 3);

-- ── Treaty configuration ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS treaty_config (
  treaty_type VARCHAR(32) NOT NULL PRIMARY KEY,
  acceptance_threshold INTEGER NOT NULL,
  breaking_penalty INTEGER NOT NULL DEFAULT 0,
  formation_bonus DOUBLE NOT NULL DEFAULT 0
);

INSERT IGNORE INTO treaty_config (treaty_type, acceptance_threshold, breaking_penalty, formation_bonus) VALUES
  ('war', -50, 0, 0),
  ('ceasefire', -30, -10, 5),
  ('peace', -7, -15, 7),
  ('non_aggression', 10, -15, 7),
  ('mutual_defense', 30, -20, 10),
  ('alliance', 50, -25, 12),
  ('trade', 0, -5, 2.5),
  ('joint_research', 5, -5, 3.5);

-- ── Schema state ───────────────────────────────────────────────────────────────
-- Stores a SHA-256 hash of schema.sql. ensureSchema() resets the database from
-- schema.sql whenever the hash changes (there is no incremental migration).
CREATE TABLE IF NOT EXISTS schema_state (
  id INT NOT NULL PRIMARY KEY,
  schema_hash TEXT NOT NULL
);

-- stats column removed: planet stats are computed on the fly in packages/shared/src/game/planetStats.ts
-- Default values for Resource sliders are set to optimize growth when a planet is first colonized, and can be adjusted by the player later.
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
  troops DOUBLE DEFAULT 0,
  pollution DOUBLE DEFAULT 0,
  focus TEXT DEFAULT 'industryResources',
  governor TEXT NOT NULL DEFAULT 'inherit',
  governor_defense_target INT NOT NULL DEFAULT 1,
  lockedSliders TEXT DEFAULT '',
  shipResources DOUBLE DEFAULT 0,
  defenseResources DOUBLE DEFAULT 0,
  industryResources DOUBLE DEFAULT 50,
  ecoResources DOUBLE DEFAULT 50,
  researchResources DOUBLE DEFAULT 0,
  terraform_progress DOUBLE DEFAULT 0,
  terraform_count INT DEFAULT 0
);

CREATE TABLE IF NOT EXISTS planet_sizes (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  size TEXT NOT NULL UNIQUE,
  population INT NOT NULL
);

CREATE TABLE IF NOT EXISTS planet_environments (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  environment TEXT NOT NULL UNIQUE,
  population_factor DOUBLE NOT NULL,
  tier TEXT NOT NULL DEFAULT 'safe',
  terraform_order INT NOT NULL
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
  y DOUBLE NOT NULL,
  system_focus TEXT DEFAULT NULL,
  governor TEXT NOT NULL DEFAULT 'inherit',
  governor_defense_target INT NOT NULL DEFAULT 1,
  deployment_target_star_id INT DEFAULT NULL,
  deployment_attack_targets TEXT DEFAULT NULL,
  defend_only_owners TEXT NOT NULL DEFAULT '',
  pd_attack_targets TEXT NOT NULL DEFAULT ''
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
  gdp_bonus INT NOT NULL,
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
  effects TEXT NOT NULL DEFAULT '{}',
  tech_name TEXT
);

-- ── Default ship designs (static config) ──────────────────────────────────────
-- These are copied to each player's ship_designs table on galaxy creation.
CREATE TABLE IF NOT EXISTS default_ship_designs (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL,
  hull_size TEXT NOT NULL,
  components TEXT NOT NULL DEFAULT '[]'
);

-- ── Ship designs (runtime, per-player) ────────────────────────────────────────
-- components: JSON array of component names, e.g. '["ftl_drive","weapon_laser"]'
CREATE TABLE IF NOT EXISTS ship_designs (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name TEXT NOT NULL,
  hull_size TEXT NOT NULL,
  components TEXT NOT NULL DEFAULT '[]',
  owner_id INT NOT NULL
);

-- ── Ships (runtime) ───────────────────────────────────────────────────────────
-- location_type: 'star' | 'planet' | 'transit'
-- location_id: star_id when at star, planet_id when at planet, origin_star_id when in transit
-- transit_progress: 0.0–1.0; advances each turn during FTL travel
-- origin_x/origin_y: the map-coordinate origin of the current FTL leg.
--   Set to the departure star's coords when starting transit.
--   Updated to the ship's interpolated position when redirected mid-flight,
--   so that travel time is measured from where the redirect occurred.
CREATE TABLE IF NOT EXISTS ships (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_id INT NOT NULL,
  design_id INT NOT NULL,
  name TEXT NOT NULL,
  location_type TEXT NOT NULL DEFAULT 'star',
  location_id INT NOT NULL,
  dest_star_id INT,
  transit_progress DOUBLE NOT NULL DEFAULT 0,
  origin_x DOUBLE NULL DEFAULT NULL,
  origin_y DOUBLE NULL DEFAULT NULL,
  hp INT NOT NULL,
  max_hp INT NOT NULL,
  is_retreating INT NOT NULL DEFAULT 0,
  dispatched_this_turn INT NOT NULL DEFAULT 0,
  fleet_id INT NULL DEFAULT NULL,
  is_blockading INT NOT NULL DEFAULT 0,
  -- comma-separated opponent player IDs this ship may attack this turn;
  -- NULL = unrestricted (default), '' = explicitly engage nobody
  attack_targets TEXT DEFAULT NULL,
  -- troops carried while loaded; NULL means full capacity, 0 means empty
  troops INT DEFAULT NULL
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
  position INT NOT NULL DEFAULT 0,
  is_trade_goods INT NOT NULL DEFAULT 0,
  is_repeat INT NOT NULL DEFAULT 0,
  credits_allocated DOUBLE NOT NULL DEFAULT 0
);

-- ── Fleets (runtime) ──────────────────────────────────────────────────────────
-- Groups of ships that move and act together.
CREATE TABLE IF NOT EXISTS fleets (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_id INT NOT NULL,
  name TEXT NOT NULL
);

-- ── Battle results (runtime) ───────────────────────────────────────────────────
-- Battle results persist until explicitly cleared by the player viewing them.
-- The json_blob column uses LONGTEXT on MySQL (64-bit size class) so large-fleet
-- battle reports do not hit the 64 KB TEXT limit; SQLite treats it as TEXT.
CREATE TABLE IF NOT EXISTS battle_results (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  turn_number INT NOT NULL,
  owner_id INT NOT NULL DEFAULT 0,
  json_blob LONGTEXT NOT NULL
);

  -- ── Diplomatic standing & tech sharing (runtime) ─────────────────────────────
-- Per-direction standing between player pairs. State is derived from standing
  -- (or active treaty), never stored.
  -- standing_score: numeric diplomatic standing (-100 to 100).
  -- previous_standing_score: snapshot from the end of the prior turn (for delta tracking).
  -- techs_shared: JSON array of tech IDs already shared between this pair.
  CREATE TABLE IF NOT EXISTS player_diplomatic_states (
      player_id INT NOT NULL,
      opponent_id INT NOT NULL,
      standing_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
      previous_standing_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
      techs_shared TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY (player_id, opponent_id)
    );

  -- ── Tribute agreements (runtime) ─────────────────────────────────────────
  -- Active tribute: one per (payer, recipient) pair.
  -- amount_per_turn: credits transferred each turn (including the turn it is created).
  -- duration: total number of turns the agreement lasts.
  -- turns_remaining: countdown; when it reaches 0, the agreement expires.
  -- total_standing_delta: total standing delta computed from standingDeltaFromCredits(amount_per_turn, opponent_income).
  -- standing_turn_share: per-turn standing portion = floor(remaining_70pct / duration).
  -- standing_applied_so_far: cumulative standing applied (immediate + per-turn).
  -- created_turn: turn number when the agreement was created.
  CREATE TABLE IF NOT EXISTS player_tributes (
    payer_id             INT NOT NULL,
    recipient_id         INT NOT NULL,
    amount_per_turn      INT NOT NULL,
    duration             INT NOT NULL,
    turns_remaining      INT NOT NULL,
    remaining_payments   INT NOT NULL,
    total_standing_delta DECIMAL(6,2) NOT NULL,
    standing_turn_share  DECIMAL(6,2) NOT NULL,
    standing_applied_so_far DECIMAL(6,2) NOT NULL DEFAULT 0.00,
    created_turn         INT NOT NULL,
    PRIMARY KEY (payer_id, recipient_id)
  );

  -- ── Diplomatic treaties (runtime) ──────────────────────────────────────
  -- Symmetric treaty between two players. player1_id < player2_id always.
  -- treaty_type: 'war', 'ceasefire', 'peace', 'non_aggression', 'mutual_defense', 'alliance', 'trade'
  -- last_proposal_turn: turn number of the last proposal (for cooldown tracking).
  -- created_turn: turn number when the treaty was created.
CREATE TABLE IF NOT EXISTS player_treaties (
     player1_id  INT NOT NULL,
     player2_id  INT NOT NULL,
     treaty_type TEXT NOT NULL,
     trade_active INTEGER NOT NULL DEFAULT 0,
     joint_research_active INTEGER NOT NULL DEFAULT 0,
     last_proposal_turn INT NOT NULL DEFAULT 0,
     last_standing_improved_turn INT NOT NULL DEFAULT 0,
     created_turn INT NOT NULL,
     goodwill_target DECIMAL(6,2) NOT NULL DEFAULT 0.00,
     goodwill_turns_remaining INT NOT NULL DEFAULT 0,
     goodwill_remaining_1_to_2 DECIMAL(6,2) NOT NULL DEFAULT 0.00,
     goodwill_remaining_2_to_1 DECIMAL(6,2) NOT NULL DEFAULT 0.00,
     PRIMARY KEY (player1_id, player2_id)
   );

  -- ── Treaty proposal cooldown tracking (runtime) ─────────────────────────
  -- Stores cooldown/standing-improvement turns per pair even when no treaty
  -- row exists, without creating a fake treaty.
  CREATE TABLE IF NOT EXISTS player_treaty_tracking (
    player1_id INT NOT NULL,
    player2_id INT NOT NULL,
    last_proposal_turn INT NOT NULL DEFAULT 0,
    last_standing_improved_turn INT NOT NULL DEFAULT 0,
    PRIMARY KEY (player1_id, player2_id)
  );

  -- ── AI diplomatic intent (runtime) ─────────────────────────────────────
  -- Directional AI posture toward an opponent. Posture transitions require
  -- several consecutive turns (hysteresis) and war/peace commitments persist
  -- across turns instead of being recomputed from momentary state.
  -- posture/pending_posture: 'neutral', 'friendly', 'hostile', 'war', 'seeking_peace'.
  CREATE TABLE IF NOT EXISTS ai_diplomatic_intents (
    player_id INT NOT NULL,
    opponent_id INT NOT NULL,
    posture TEXT NOT NULL DEFAULT 'neutral',
    pending_posture TEXT,
    pending_posture_turns INT NOT NULL DEFAULT 0,
    posture_changed_turn INT NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, opponent_id)
  );

  -- ── AI attack campaigns (runtime) ──────────────────────────────────────
  -- Persists the target planets selected when an offensive war is approved.
  -- target_planets: JSON array of { planetId, starId, origin, addedTurn }.
  -- status: 'pending', 'active', 'completed', or 'abandoned'.
  CREATE TABLE IF NOT EXISTS ai_attack_campaigns (
    player_id INT NOT NULL,
    opponent_id INT NOT NULL,
    target_planets TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending',
    captured_initial_targets INT NOT NULL DEFAULT 0,
    unwinnable_turns INT NOT NULL DEFAULT 0,
    created_turn INT NOT NULL DEFAULT 0,
    updated_turn INT NOT NULL DEFAULT 0,
    abandoned_turn INT NOT NULL DEFAULT 0,
    abandon_reason TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (player_id, opponent_id)
  );

  -- ── Pending AI treaty offers (runtime) ──────────────────────────────────
  -- Non-war treaty offers from AI players to the human player wait here while
  -- next-turn processing is paused for a decision.
  -- status: 'pending', 'accepted', or 'declined'.
  CREATE TABLE IF NOT EXISTS pending_treaty_offers (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    proposer_id INT NOT NULL,
    recipient_id INT NOT NULL,
    treaty_type TEXT NOT NULL,
    turn_number INT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    sweeteners TEXT NOT NULL DEFAULT '{}',
    counter_attempted INTEGER NOT NULL DEFAULT 0
  );

  -- ── Add Human species ──────────────────────────────
  INSERT IGNORE INTO species (name, description, homeworld_name, optimal_env) VALUES
    ('Human', 'Good diplomats.', 'Earth', 'terran');

INSERT IGNORE INTO planet_sizes (size, population) VALUES
  ('tiny', 4),
  ('small', 6),
  ('medium', 8),
  ('large', 10),
  ('huge', 12);

INSERT IGNORE INTO planet_environments (environment, population_factor, tier, terraform_order) VALUES
  ('radiated', 0.1, 'harsh', 1),
  ('toxic',    0.2, 'harsh', 2),
  ('inferno',  0.3, 'harsh', 3),
  ('dead',     0.4, 'marginal', 4),
  ('tundra',   0.5, 'marginal', 5),
  ('barren',   0.6, 'marginal', 6),
  ('minimal',  0.7, 'marginal', 7),
  ('desert',   0.8, 'safe', 8),
  ('steppe',   0.9, 'safe', 9),
  ('arid',     1.0, 'safe', 10),
  ('ocean',    1.1, 'safe', 11),
  ('terran',   1.2, 'safe', 12),
  ('gaia',     1.5, 'safe', 13);

INSERT IGNORE INTO planet_specials (special, bonus_factor, applied_to, prob_cutoff, description) VALUES
   ('none',          1,    'gdp',   100, 'No special traits.'),
   ('ultra-poor',    0.33, 'gdp',   3, 'Ultra-poor: GDP reduced to 33%.'),
   ('poor',          0.66, 'gdp',   6, 'Poor: GDP reduced to 66%.'),
   ('rich',          2,    'gdp',   93, 'Rich: GDP doubled (+100%).'),
   ('ultra-rich',    3,    'gdp',   96, 'Ultra-rich: GDP tripled (+200%).'),
  ('inspiring',     2,    'research',   97, 'Inspiring: Research output doubled (+100%).'),
  ('orion',         4,    'research',   100, 'Orion: Research output quadrupled (+300%).'),
  ('hostile',       0.5,  'pop_growth', 6, 'Hostile: Population growth halved (-50%).'),
  ('fertile',       1.5,  'pop_growth', 97, 'Fertile: Population growth increased by 50%.'),
  ('gaia',          2,    'pop_growth', 100, 'Gaia: Population growth doubled (+100%).');

INSERT IGNORE INTO star_types (type, prob, prob_old, prob_young, gdp_bonus, pop_growth_bonus, research_bonus, environment_bonus, size_bonus, description) VALUES
  ('red-dwarf', 28, 30, 15, -10,    5,   0,  -5, -10, 'Red dwarf: Common and stable. Planets tend to be smaller with harsher environments, but population growth is slightly favored.'),
  ('red',       25, 27, 20,  -5,    5,   0,   0,  -5, 'Red star: Very common. Slightly smaller planets with modestly harsher environments. Population growth is mildly favored.'),
  ('orange',    20, 22, 18,  -2,    7,   0,  10,   0, 'Orange star: Fairly common. Mild environment bonus, making favorable climates somewhat more likely. Population growth is moderately helped.'),
  ('yellow',    17, 17, 15,   0,   10,   5,  15,   5, 'Yellow star: Balanced bonuses — larger planets and favorable environments are somewhat more likely. Population and research are mildy boosted.'),
  ('white',     15, 10, 20,   5,    0,   0,   5,  10, 'White star: More common in young galaxies. Larger planets and slightly better environments are favored. GDP on planets receives a mild boost.'),
  ('blue',      10,  5, 15,  10,  -10,   0, -10,  15, 'Blue giant: Hot and young. Significantly larger planets with harsh environments. GDP is strong but population struggles.'),
  ('neutron',    3,  5,  2,  30, -100,  50, -40, -25, 'Neutron star: Rare and extreme. Massive GDP and research bonuses, but population can barely survive. Very small planets with hostile environments.'),
  ('blackhole',  2,  4,  1,  50, -100,  80, -80, -50, 'Black hole: The rarest and most extreme. Huge GDP and research potential, but life cannot endure — population growth is nearly impossible. Tiny planets with the harshest environments.');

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
  ('ftl_drive',      2,  100, 'small',  '{"ftl":true}'),
  ('colony_base',    8, 500, 'medium', '{"colonize":true,"pop":0.1,"factories":2}'),
   ('colony_pod',     2,  30, NULL,   '{"transport_pop":0.1}'),
   ('troop_pod',      2,  40, NULL,     '{"troops":1}'),
   ('weapon_laser',   2,  40, NULL,     '{"attack":2}'),
   ('armor_plating',  2,  40, NULL,     '{"hp_bonus":20}');

-- Ship components gated behind tech
INSERT IGNORE INTO ship_components (name, slot_cost, production_cost, min_hull_size, effects, tech_name) VALUES
  ('weapon_missile',       2,  55, NULL,     '{"attack":4}',                    'Missile Systems'),
  ('weapon_plasma',        2,  70, 'medium', '{"attack":8}',                    'Plasma Weapons'),
  ('weapon_particle',      2,  90, 'medium', '{"attack":12}',                   'Particle Weapons'),
  ('weapon_tachyon',       2, 115, 'large',  '{"attack":16}',                   'Tachyon Weapons'),
  ('weapon_antimatter',    2, 145, 'large',  '{"attack":20}',                   'Antimatter Weapons'),
  ('armor_improved',       2,  60, NULL,     '{"hp_bonus":40}',                 'Improved Armor'),
  ('armor_advanced',       2,  90, NULL,     '{"hp_bonus":60}',                 'Advanced Armor'),
  ('armor_reinforced',     2, 130, NULL,     '{"hp_bonus":80}',                 'Reinforced Armor'),
  ('armor_quantum',        2, 190, NULL,     '{"hp_bonus":110}',                'Quantum Armor'),
  ('armor_dark_matter',    2, 280, NULL,     '{"hp_bonus":150}',                'Dark Matter Armor'),
  ('shield_deflector',     2,  80, NULL,     '{"shield":1}',                    'Deflector Shields'),
  ('shield_barrier',       2, 140, NULL,     '{"shield":4}',                    'Barrier Shields'),
  ('shield_phase',         2, 220, NULL,     '{"shield":8}',                    'Phase Shields'),
  ('shield_quantum',       2, 320, NULL,     '{"shield":10}',                   'Quantum Shields');

-- Default ship designs (copied to each player on galaxy creation)
INSERT IGNORE INTO default_ship_designs (name, hull_size, components) VALUES
  ('Colony Base',     'medium',    '["colony_base"]'),
  ('Colony Ship',     'large',   '["ftl_drive","colony_base"]'),
  ('Colonist Transport', 'tiny', '["colony_pod"]'),
  ('Interstellar Colonist Transport', 'small', '["ftl_drive","colony_pod"]'),
   ('Troop Transport',     'tiny', '["troop_pod"]'),
   ('Interstellar Troop Transport', 'small', '["ftl_drive","troop_pod"]'),
   ('Scout',           'small',    '["ftl_drive"]'),
  ('Destroyer',       'small',    '["ftl_drive","weapon_laser"]'),
  ('Frigate',         'medium',   '["ftl_drive","weapon_laser","weapon_laser","armor_plating"]'),
  ('Cruiser',         'large',    '["ftl_drive","weapon_laser","weapon_laser","weapon_laser","weapon_laser","armor_plating","armor_plating"]'),
  ('Battleship',      'huge',     '["ftl_drive","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","armor_plating","armor_plating","armor_plating","armor_plating"]'),
  ('Dreadnought',     'gigantic', '["ftl_drive","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","weapon_laser","armor_plating","armor_plating","armor_plating","armor_plating","armor_plating","armor_plating","armor_plating"]'),
  ('Crusader',        'large',    '["ftl_drive","weapon_laser","weapon_laser","weapon_laser","armor_plating","armor_plating","armor_plating"]');

-- ── Technology definitions ─────────────────────────────────────────────────────
-- ── Industry: improves industry output or reduces industry cost ────────────────
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('GDP Efficiency',        'Optimize economic output per capita.',        'industry',    2, 60, 'set', 'players', 'gdp',              '1.2',  '1.2 GDP per capita'),
  ('GDP Optimization',      'Advanced economic optimization techniques.',  'industry',    4, 150,'set', 'players', 'gdp',              '1.4',  '1.4 GDP per capita'),
  ('Industrial Revolution', 'Revolutionary industrial methods.',           'industry',    6, 300,'set', 'players', 'gdp',              '1.6',  '1.6 GDP per capita'),
  ('Economic Singularity',  'Maximum economic efficiency.',                'industry',    8, 600,'set', 'players', 'gdp',              '1.8',  '1.8 GDP per capita'),
  ('Economic Singularity II','Ultra-efficient economic methods.',          'industry',   10, 800,'set', 'players', 'gdp',              '2.0',  '2.0 GDP per capita');

-- Factory costs (industry category)
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Mass Production',       'Industrial scale manufacturing.',         'industry',    1, 30, 'set', 'players', 'industry_cost',     '8',  '8 PP factory build cost'),
  ('Factory Optimization',  'Advanced factory management techniques.', 'industry',    3, 100, 'set', 'players', 'industry_cost',     '7',  '7 PP factory build cost'),
  ('Factory Efficiency',    'Highly efficient factory designs.',       'industry',    5, 200,'set', 'players', 'industry_cost',     '6',  '6 PP factory build cost'),
  ('Industrial Automation', 'Automated production lines.',             'industry',    7, 400,'set', 'players', 'industry_cost',     '5',  '5 PP factory build cost'),
  ('Factory Singularity',   'Maximum factory efficiency.',             'industry',    9, 700,'set', 'players', 'industry_cost',     '4',  '4 PP factory build cost'),
  ('Factory Singularity II','Ultra-efficient factory designs.',        'industry',   11, 1200,'set', 'players', 'industry_cost',     '3',  '3 PP factory build cost');


-- Factory techs (industry category)
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Atomation',             'Increased number of factories per capita.',             'industry',    1, 45, 'set', 'players', 'industry_per_capita', '15', '15 Factories per billion population'),
  ('Factory Expansion',     'Advanced factory construction techniques.',             'industry',    3, 100, 'set', 'players', 'industry_per_capita', '20', '20 Factories per billion population'),
  ('Mega Factories',        'Massive industrial complexes.',                         'industry',    5, 250,'set', 'players', 'industry_per_capita', '25', '25 Factories per billion population'),
  ('Industrial Megacities', 'Highly efficient industrial megacities.',               'industry',    7, 400,'set', 'players', 'industry_per_capita', '30', '30 Factories per billion population'),
  ('Factory Singularity',   'Maximum factory density.',                              'industry',    9, 700,'set', 'players', 'industry_per_capita', '35', '35 Factories per billion population'),
  ('Factory Singularity II','Ultra-efficient factory density.',                      'industry',   11, 1200,'set', 'players', 'industry_per_capita', '40', '40 Factories per billion population');

-- Credit economy techs (industry category)
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Credit Economy I',   'Improved credit generation.',          'industry', 2,  60,  'set', 'players', 'credits_per_gdp', '0.25', '0.25 credits per GDP'),
  ('Credit Economy II',  'Advanced credit generation.',          'industry', 4,  150,  'set', 'players', 'credits_per_gdp', '0.3',  '0.3 credits per GDP'),
  ('Credit Economy III', 'Creative credit generation.',          'industry', 6, 300,  'set', 'players', 'credits_per_gdp', '0.35', '0.35 credits per GDP'),
  ('Credit Economy IV',  'Efficient credit generation.',         'industry', 8, 600,  'set', 'players', 'credits_per_gdp', '0.4',  '0.4 credits per GDP'),
  ('Credit Economy V',   'Ultra-efficient credit generation.',   'industry', 10, 800, 'set', 'players', 'credits_per_gdp', '0.5',  '0.5 credits per GDP');

-- ── Research: improves research output or unlocks new techs ──────────────────────
-- Research output chain (multiply, cumulative: each level +20%)
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Computing',               'Advanced data processing. Cumulative research bonus.',          'research', 1,   30, 'multiply', 'players', 'research', '1.2', '+20% research output (cumulative)'),
  ('Data Storage',            'Massive data processing arrays. Cumulative research bonus.',    'research', 2,   80, 'multiply', 'players', 'research', '1.2', '+20% research output (cumulative)'),
  ('Quantum Computing',       'Breakthrough computational methods. Cumulative research bonus.', 'research', 3,  150, 'multiply', 'players', 'research', '1.2', '+20% research output (cumulative)'),
  ('Photonic Computing',      'Photonic logic circuits. Cumulative research bonus.',           'research', 4,  220, 'multiply', 'players', 'research', '1.2', '+20% research output (cumulative)'),
  ('Molecular Computing',     'Molecular-scale computation. Cumulative research bonus.',       'research', 5,  320, 'multiply', 'players', 'research', '1.2', '+20% research output (cumulative)'),
  ('Neural Networks',         'Neural network architectures. Cumulative research bonus.',      'research', 6,  450, 'multiply', 'players', 'research', '1.2', '+20% research output (cumulative)'),
  ('Quantum Networks',        'Distributed quantum networks. Cumulative research bonus.',      'research', 7,  600, 'multiply', 'players', 'research', '1.2', '+20% research output (cumulative)'),
  ('Dimensional Computing',   'Dimensional computation. Cumulative research bonus.',           'research', 8,  800, 'multiply', 'players', 'research', '1.2', '+20% research output (cumulative)'),
  ('Hyperdimensional Computing', 'Hyperdimensional computation. Cumulative research bonus.',    'research', 9, 1100, 'multiply', 'players', 'research', '1.2', '+20% research output (cumulative)');

-- Research per capita chain (set, non-cumulative)
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Improved Laboratories',    'Better facilities for scientific research.',        'research', 1,   35, 'set', 'players', 'research_per_capita', '1.25', '1.25 research per capita'),
  ('Advanced Laboratories',    'State-of-the-art research facilities.',             'research', 2,   80, 'set', 'players', 'research_per_capita', '1.3',  '1.3 research per capita'),
  ('Hyper Laboratories',       'Quantum-enhanced research complexes.',              'research', 3,  150, 'set', 'players', 'research_per_capita', '1.5',  '1.5 research per capita'),
  ('Research Institutes',      'Dedicated planetwide research institutes.',        'research', 4,  230, 'set', 'players', 'research_per_capita', '1.75', '1.75 research per capita'),
  ('Fusion Laboratories',      'Fusion-powered research complexes.',               'research', 5,  330, 'set', 'players', 'research_per_capita', '2.0',  '2.0 research per capita'),
  ('Sentient Laboratories',    'Self-directed research facilities.',               'research', 6,  460, 'set', 'players', 'research_per_capita', '2.25', '2.25 research per capita'),
  ('Metadimensional Labs',     'Metadimensional research complexes.',              'research', 7,  650, 'set', 'players', 'research_per_capita', '2.5',  '2.5 research per capita'),
  ('Dimensional Laboratories', 'Dimensional research facilities.',                 'research', 8,  850, 'set', 'players', 'research_per_capita', '2.75', '2.75 research per capita'),
  ('Transcendent Laboratories','Transcendent research complexes.',                 'research', 9, 1200, 'set', 'players', 'research_per_capita', '3.0',  '3.0 research per capita');

-- ── Defense: reduces defense cost or unlocks new ship components ─────────────────
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Orbital Defense',      'Basic satellite shield networks.',      'defense',     1, 25, 'multiply', 'players', 'defense_cost',       '0.8',  '-20% defense cost'),
  ('Shield Harmonics',     'Advanced shield modulation.',           'defense',     2, 70, 'multiply', 'players', 'defense_cost',      '0.85', '-15% defense cost');

-- Ship component techs (defense category) — weapons and armor levels 1-10
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Improved Armor',       'Reinforced hull plating.',             'defense',  1,   45, 'unmask', 'ship_components', 'tech_name', 'armor_improved',    'Unlock improved armor component'),
  ('Missile Systems',      'Guided missile weapon systems.',        'defense',  2,   90, 'unmask', 'ship_components', 'tech_name', 'weapon_missile',    'Unlock missile weapon component'),
  ('Plasma Weapons',       'Directed energy plasma emitters.',      'defense',  3,  120, 'unmask', 'ship_components', 'tech_name', 'weapon_plasma',     'Unlock plasma weapon component'),
  ('Advanced Armor',       'Advanced composite hull plating.',      'defense',  4,  200, 'unmask', 'ship_components', 'tech_name', 'armor_advanced',    'Unlock advanced armor component'),
  ('Particle Weapons',     'Particle beam weapon systems.',         'defense',  5,  300, 'unmask', 'ship_components', 'tech_name', 'weapon_particle',   'Unlock particle weapon component'),
  ('Reinforced Armor',     'Reinforced multi-layer hull plating.',  'defense',  6,  450, 'unmask', 'ship_components', 'tech_name', 'armor_reinforced',  'Unlock reinforced armor component'),
  ('Tachyon Weapons',      'Faster-than-light tachyon beams.',      'defense',  7,  650, 'unmask', 'ship_components', 'tech_name', 'weapon_tachyon',    'Unlock tachyon weapon component'),
  ('Quantum Armor',        'Quantum-stabilized hull plating.',      'defense',  8,  850, 'unmask', 'ship_components', 'tech_name', 'armor_quantum',     'Unlock quantum armor component'),
  ('Antimatter Weapons',   'Antimatter annihilation beams.',        'defense',  9, 1200, 'unmask', 'ship_components', 'tech_name', 'weapon_antimatter', 'Unlock antimatter weapon component'),
  ('Dark Matter Armor',    'Dark matter infused hull plating.',     'defense', 10, 1600, 'unmask', 'ship_components', 'tech_name', 'armor_dark_matter', 'Unlock dark matter armor component');

-- Shield techs (defense category) — milestone levels 1, 4, 7, 10
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Deflector Shields',    'Basic energy deflector shielding.',     'defense',  1,   55, 'unmask', 'ship_components', 'tech_name', 'shield_deflector', 'Unlock deflector shield component'),
  ('Barrier Shields',      'Layered energy barrier shielding.',     'defense',  4,  250, 'unmask', 'ship_components', 'tech_name', 'shield_barrier',   'Unlock barrier shield component'),
  ('Phase Shields',        'Phased energy shielding.',              'defense',  7,  750, 'unmask', 'ship_components', 'tech_name', 'shield_phase',     'Unlock phase shield component'),
  ('Quantum Shields',      'Quantum-enhanced shielding.',           'defense', 10, 1800, 'unmask', 'ship_components', 'tech_name', 'shield_quantum',   'Unlock quantum shield component');

-- Ground weapons tech (in defense category)
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Ground Lasers',         'Basic infantry beam weapons.',            'defense', 1, 30,  'multiply', 'players', 'troop_attack', '1.25', '+25% ground attack'),
  ('Assault Rifles',        'Automatic fire infantry weapons.',        'defense', 2, 60,  'multiply', 'players', 'troop_attack', '1.25', '+25% ground attack'),
  ('Plasma Rifles',         'Energy-powered infantry weapons.',        'defense', 3, 100, 'multiply', 'players', 'troop_attack', '1.33', '+33% ground attack'),
  ('Powered Armor',         'Infantry exoskeleton armor systems.',     'defense', 4, 200, 'multiply', 'players', 'troop_attack', '1.5',  '+50% ground attack'),
  ('Orbital Strike Support', 'Precision orbital bombardment support.', 'defense', 5, 400, 'multiply', 'players', 'troop_attack', '2.0',  '+100% ground attack');

-- Sensor upgrades (in defense category) — every level tracking FTL speed growth.
-- Planet detection reaches galaxy-wide coverage at level 8 (1.6); ship detection
-- at level 9 (1.6). No further sensor techs are needed beyond those levels.
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Long Range Sensors',    'Enhanced deep space detection.',             'defense',  1,   35, 'set', 'players', 'detection_range',      '0.10', 'Detection range ({{detection}})'),
  ('Planetary Scanners',    'Improved planetary sensor grids.',            'defense',  2,   60, 'set', 'players', 'detection_range',      '0.20', 'Detection range ({{detection}})'),
  ('Deep Space Sensors',    'Expanded deep space sensor arrays.',          'defense',  3,  150, 'set', 'players', 'detection_range',      '0.30', 'Detection range ({{detection}})'),
  ('Deep Space Arrays',     'Long-range planetary sensor arrays.',         'defense',  4,  230, 'set', 'players', 'detection_range',      '0.40', 'Detection range ({{detection}})'),
  ('Gravimetric Sensors',   'Gravimetric anomaly detection.',              'defense',  5,  330, 'set', 'players', 'detection_range',      '0.50', 'Detection range ({{detection}})'),
  ('Quantum Sensors',       'Quantum-enhanced sensor networks.',            'defense',  6,  460, 'set', 'players', 'detection_range',      '0.60', 'Detection range ({{detection}})'),
  ('Tachyon Sensors',       'Faster-than-light sensor sweeps.',            'defense',  7,  650, 'set', 'players', 'detection_range',      '0.80', 'Detection range ({{detection}})'),
  ('Galactic Sensors',      'Galaxy-spanning sensor coverage.',            'defense',  8,  850, 'set', 'players', 'detection_range',      '1.60', 'Detection range ({{detection}})'),
  ('Short Range Comms',     'Basic inter-ship communication links.',       'defense',  1,   35, 'set', 'players', 'ship_detection_range', '0.02', 'Ship detection range ({{ship_detection}})'),
  ('Subpropulsion Comms',   'Intercept and decode signals.',               'defense',  2,   60, 'set', 'players', 'ship_detection_range', '0.04', 'Ship detection range ({{ship_detection}})'),
  ('Subspace Comms',        'Subspace communication relays.',              'defense',  3,  150, 'set', 'players', 'ship_detection_range', '0.06', 'Ship detection range ({{ship_detection}})'),
  ('Deep Space Comms',      'Long-range ship communication arrays.',       'defense',  4,  230, 'set', 'players', 'ship_detection_range', '0.10', 'Ship detection range ({{ship_detection}})'),
  ('Gravimetric Comms',     'Gravimetric signal relay networks.',          'defense',  5,  330, 'set', 'players', 'ship_detection_range', '0.17', 'Ship detection range ({{ship_detection}})'),
  ('Quantum Comms',         'Quantum-entangled communication links.',      'defense',  6,  460, 'set', 'players', 'ship_detection_range', '0.25', 'Ship detection range ({{ship_detection}})'),
  ('Tachyon Comms',         'Faster-than-light fleet communication.',      'defense',  7,  650, 'set', 'players', 'ship_detection_range', '0.40', 'Ship detection range ({{ship_detection}})'),
  ('Dark Matter Comms',     'Dark matter signal relay networks.',          'defense',  8,  850, 'set', 'players', 'ship_detection_range', '0.80', 'Ship detection range ({{ship_detection}})'),
  ('Omniscient Comms',      'Galaxy-spanning communication coverage.',     'defense',  9, 1200, 'set', 'players', 'ship_detection_range', '1.60', 'Ship detection range ({{ship_detection}})');

-- Fleet control upgrades (in defense category)
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Remote Redirect',      'Redirect ships across sectors.',        'defense', 3, 120, 'set', 'players', 'can_redirect_ships', '1', 'Enable remote ship redirection'),
  ('FTL Interception',     'Intercept enemy ships during FTL transit.', 'defense', 4, 200, 'set', 'players', 'can_intercept', '1', 'Enable FTL ship interception');

-- Warp field disruptor (in defense category)
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Warp Field Disruptor', 'Slow hostile ships near defended planets.', 'defense', 7, 650, 'set', 'players', 'warp_field_disruptor', '1', 'Slows hostile ships near defended planets');

-- ── Planetology: improves population growth, reduces waste, or unlocks terraforming
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Basic Biology',        'Fundamental life science.',             'planetology', 1, 30, 'multiply', 'players', 'pop_growth',          '1.15', '+15% population growth'),
  ('Waste Reduction',      'Clean production methods.',             'planetology', 1, 35, 'multiply', 'players', 'waste',               '0.75', '-25% waste production'),
  ('Waste Cleanup',        'Advanced pollution remediation.',       'planetology', 2,  80,'multiply', 'players', 'waste_cost',          '0.7',  '-30% waste cleanup cost'),
  ('Pop Cost Reduction',   'Lower resource needs per capita.',      'planetology', 3, 130,'multiply', 'players', 'additional_pop_cost', '0.75', '-25% population cost');

-- Colony base techs for uncolonizable environments
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Colony: Minimal World',    'Outpost for minimal worlds.',         'planetology', 2, 120, 'append', 'players', 'colonizable_env', 'minimal', 'Unlock minimal colony base + colonize minimal worlds'),
  ('Colony: Barren World',     'Outpost for barren worlds.',          'planetology', 3, 150, 'append', 'players', 'colonizable_env', 'barren', 'Unlock barren colony base + colonize barren worlds'),
  ('Colony: Tundra World',     'Outpost for tundra worlds.',          'planetology', 4, 200, 'append', 'players', 'colonizable_env', 'tundra', 'Unlock tundra colony base + colonize tundra worlds'),
  ('Colony: Dead World',       'Outpost for dead worlds.',            'planetology', 5, 250, 'append', 'players', 'colonizable_env', 'dead', 'Unlock dead colony base + colonize dead worlds'),
  ('Colony: Inferno World',    'Outpost for inferno worlds.',         'planetology', 6, 300, 'append', 'players', 'colonizable_env', 'inferno', 'Unlock inferno colony base + colonize inferno worlds'),
  ('Colony: Toxic World',      'Outpost for toxic worlds.',           'planetology', 7, 400, 'append', 'players', 'colonizable_env', 'toxic', 'Unlock toxic colony base + colonize toxic worlds'),
  ('Colony: Radiated World',   'Outpost for radiated worlds.',        'planetology', 8, 500, 'append', 'players', 'colonizable_env', 'radiated', 'Unlock radiated colony base + colonize radiated worlds');

-- Terraforming techs to improve planet environments (depend on respective colony base)
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Terraforming',   'Terraform minimal worlds.',             'planetology', 2, 100,'set',      'players', 'terraform_level',  '1',      'Enable terraforming from minimal+'),
  ('Terraforming II','Terraform barren worlds.',              'planetology', 3, 180,'set',      'players', 'terraform_level',  '2',      'Enable terraforming from barren+'),
  ('Terraforming III',         'Terraform tundra worlds.',            'planetology', 4, 250, 'set', 'players', 'terraform_level', '3', 'Enable terraforming from tundra+'),
  ('Terraforming IV',          'Terraform dead worlds.',              'planetology', 5, 350, 'set', 'players', 'terraform_level', '4', 'Enable terraforming from dead+'),
  ('Terraforming V',           'Terraform inferno worlds.',           'planetology', 6, 500, 'set', 'players', 'terraform_level', '5', 'Enable terraforming from inferno+'),
  ('Terraforming VI',          'Terraform toxic worlds.',             'planetology', 7, 700, 'set', 'players', 'terraform_level', '6', 'Enable terraforming from toxic+'),
  ('Terraforming VII',         'Terraform radiated worlds.',          'planetology', 8,  1000,'set', 'players', 'terraform_level', '7', 'Enable terraforming from radiated+'),
  ('Gaia Terraforming',        'Transform planets into full Gaia worlds.', 'planetology', 9, 1500,'set', 'players', 'terraform_level', '8', 'Unlock terraforming terran to gaia');

-- Improved colonization techs (planetology, no prerequisites, double capacity each level)
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Improved Colonization I',  'Enhanced colonization vessel capacity.',  'planetology', 1, 25,  'multiply', 'players', 'colony_multiplier', '2', '2x colonization capacity'),
  ('Improved Colonization II', 'Enhanced colonization vessel capacity.',  'planetology', 3, 150, 'multiply', 'players', 'colony_multiplier', '2', '4x colonization capacity'),
  ('Improved Colonization III','Enhanced colonization vessel capacity.',  'planetology', 5, 300, 'multiply', 'players', 'colony_multiplier', '2', '8x colonization capacity'),
  ('Improved Colonization IV', 'Enhanced colonization vessel capacity.',  'planetology', 7, 600, 'multiply', 'players', 'colony_multiplier', '2', '16x colonization capacity');

-- ── Propulsion: improves ship range and speed ──
-- Fuel tank chain (range) — Level 1 through 10
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Improved Fuel Tanks',    'Better fuel storage for extended range.',           'propulsion', 1,  25, 'set', 'players', 'max_ship_range', '0.15',  '+50% range ({{range}})'),
  ('High Flux Fuel Tanks',   'Higher capacity fuel reserves.',                    'propulsion', 2,  60, 'set', 'players', 'max_ship_range', '0.20',  '2x range ({{range}})'),
  ('Phased Fuel Tanks',      'Armored fuel bladders for deep space.',             'propulsion', 3, 100, 'set', 'players', 'max_ship_range', '0.30',  '3x range ({{range}})'),
  ('Quantum Fuel Cells',     'Quantum-stabilized energy storage.',                'propulsion', 4, 150, 'set', 'players', 'max_ship_range', '0.40',  '4x range ({{range}})'),
  ('Warp Drive Fuel',        'Fuel optimized for warp transit.',                  'propulsion', 5, 200, 'set', 'players', 'max_ship_range', '0.5',   '5x range ({{range}})'),
  ('Hyper Fuel Reactor',     'Self-sustaining fusion fuel reactor.',              'propulsion', 6, 250, 'set', 'players', 'max_ship_range', '0.6',   '6x range ({{range}})'),
  ('Dark Energy Tanks',      'Harness dark energy for propulsion.',               'propulsion', 7, 300, 'set', 'players', 'max_ship_range', '0.7',   '7x range ({{range}})'),
  ('Void Drive Capacitors',  'Store vacuum energy for unlimited hops.',           'propulsion', 8, 450, 'set', 'players', 'max_ship_range', '0.80',  '8x range ({{range}})'),
  ('Singularity Harness',    'Micro-singularity powered range extension.',        'propulsion', 9, 600, 'set', 'players', 'max_ship_range', '1.00',  '10x range ({{range}})'),
  ('Infinite Range Engine',  'Transcends spatial limitations within the galaxy.', 'propulsion', 10, 1200, 'set', 'players', 'max_ship_range', '2.0',  'Galaxy wide range ({{range}})'); -- Note: Level 10 is effectively infinite range, because the diagonal across the galaxy is approximately 1.42, so we set it to 2.0 to ensure it covers the entire map. Larger values caused problems when drawing the range limnit circles.

-- FTL speed chain — Level 2 through 10 (L1 is tech 8)
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('FTL Boost',               'Increased hyperlane velocity.',                'propulsion', 1,  25, 'set', 'players', 'ftl_speed', '0.025', '2x FTL speed ({{speed}}/turn)'),
  ('Flux Drive',              'Increased Energy flux of FTL drives.',         'propulsion', 2,  60, 'set', 'players', 'ftl_speed', '0.05',  '4x FTL speed ({{speed}}/turn)'),
  ('Hyper Drive',             'Optimize phase wave synchronization.',         'propulsion', 3,  80, 'set', 'players', 'ftl_speed', '0.075', '6x FTL speed ({{speed}}/turn)'),
  ('Quantum Slipstream',      'Ride quantum vacuum fluctuations.',            'propulsion', 4, 100, 'set', 'players', 'ftl_speed', '0.1',   '8x FTL speed ({{speed}}/turn)'),
  ('Warp Core',               'Increase warp core output.',                   'propulsion', 5, 130, 'set', 'players', 'ftl_speed', '0.125', '10x FTL speed ({{speed}}/turn)'),
  ('Phase Drive',             'Safely push hyper engines past limits.',       'propulsion', 6, 160, 'set', 'players', 'ftl_speed', '0.15',  '12x FTL speed ({{speed}}/turn)'),
  ('Dark Energy Propulsion',  'Dark energy accelerates FTL transit.',         'propulsion', 7, 200, 'set', 'players', 'ftl_speed', '0.2',   '16x FTL speed ({{speed}}/turn)'),
  ('Void Drive',              'Tap the void for faster jumps.',               'propulsion', 8, 250, 'set', 'players', 'ftl_speed', '0.4',   '32x FTL speed ({{speed}}/turn)'),
  ('Singularity Accelerator', 'Micro-singularity boosts FTL velocity.',       'propulsion', 9, 300, 'set', 'players', 'ftl_speed', '0.8',   '64x FTL speed ({{speed}}/turn)'),
  ('Infinite Improbability Drive', 'Near-instantaneous hyperspace travel.',   'propulsion', 10, 500, 'set', 'players', 'ftl_speed', '1.5',  'Instant FTL travel ({{speed}}/turn)');

-- Deep warp bubble (in propulsion category) — negates disruptors while passing by
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Deep Warp Bubble', 'Shield ships from warp field disruptors while passing through hostile space.', 'propulsion', 8, 250, 'set', 'players', 'deep_warp_bubble', '1', 'Negates warp field disruptors while passing through hostile space');


-- ── Sociology: diplomacy, trade, treaties, and AI governors ───────────────────
INSERT IGNORE INTO tech (name, description, category, level, cost, operation, target_table, target_column, target_value, effect) VALUES
  ('Diplomatic Protocols', 'Establish formal diplomatic relations with other empires.', 'sociology', 1, 30, 'set', 'players', 'diplomacy_enabled', '1', 'Enable peaceful diplomacy'),
  ('Trade Diplomacy', 'Negotiate more profitable trade agreements.', 'sociology', 2, 70, 'set', 'players', 'trade_revenue_factor', '1.2', '1.2x trade revenue'),
  ('Joint Research', 'Share research facilities with treaty partners.', 'sociology', 2, 70, 'set', 'players', 'joint_research_factor', '1.2', '1.2x joint research bonus'),
  ('Treaty Negotiation I', 'Improve the terms of diplomatic treaties.', 'sociology', 3, 120, 'set', 'players', 'treaty_threshold_factor', '0.9', '10% lower positive treaty thresholds'),
  ('Trade Diplomacy II', 'Advanced trade agreements increase revenue.', 'sociology', 4, 180, 'set', 'players', 'trade_revenue_factor', '1.4', '1.4x trade revenue'),
  ('Joint Research II', 'Integrated research programs improve collaboration.', 'sociology', 4, 180, 'set', 'players', 'joint_research_factor', '1.4', '1.4x joint research bonus'),
  ('Treaty Negotiation II', 'Stronger diplomatic leverage in treaty talks.', 'sociology', 5, 260, 'set', 'players', 'treaty_threshold_factor', '0.8', '20% lower positive treaty thresholds'),
  ('Administrative Governors', 'Delegate planetary administration to AI governors.', 'sociology', 6, 350, 'set', 'players', 'governors_enabled', '1', 'Enable AI governors'),
  ('Trade Diplomacy III', 'Extensive trade networks increase revenue.', 'sociology', 6, 350, 'set', 'players', 'trade_revenue_factor', '1.6', '1.6x trade revenue'),
  ('Joint Research III', 'Shared laboratories multiply research output.', 'sociology', 6, 350, 'set', 'players', 'joint_research_factor', '1.6', '1.6x joint research bonus'),
  ('Treaty Negotiation III', 'Expert diplomatic negotiation.', 'sociology', 7, 480, 'set', 'players', 'treaty_threshold_factor', '0.7', '30% lower positive treaty thresholds'),
  ('Trade Diplomacy IV', 'Integrated galactic trade increases revenue.', 'sociology', 8, 650, 'set', 'players', 'trade_revenue_factor', '1.8', '1.8x trade revenue'),
  ('Joint Research IV', 'Galaxy-wide research collaboration.', 'sociology', 8, 650, 'set', 'players', 'joint_research_factor', '1.8', '1.8x joint research bonus'),
  ('Treaty Negotiation IV', 'Masterful diplomatic negotiation.', 'sociology', 9, 900, 'set', 'players', 'treaty_threshold_factor', '0.6', '40% lower positive treaty thresholds'),
  ('Trade Diplomacy V', 'Maximum trade revenue through diplomatic integration.', 'sociology', 10, 1250, 'set', 'players', 'trade_revenue_factor', '2.0', '2.0x trade revenue'),
  ('Joint Research V', 'Maximum research output through scientific integration.', 'sociology', 10, 1250, 'set', 'players', 'joint_research_factor', '2.0', '2.0x joint research bonus'),
  ('Treaty Negotiation V', 'Unmatched diplomatic skill.', 'sociology', 11, 1700, 'set', 'players', 'treaty_threshold_factor', '0.5', '50% lower positive treaty thresholds');
