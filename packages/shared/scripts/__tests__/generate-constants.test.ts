import { describe, it, expect } from 'vitest';
import {
  parseSchemaForConstants,
  generateConstants,
  generateRlObservationConfig,
} from '../generate-constants.js';
import { REAL_SCHEMA_SQL } from './schemaFixture.js';

describe('generateConstants', () => {
  it('derives terraform levels from schema tech rows', () => {
    const sql = `
      CREATE TABLE tech (name TEXT, category TEXT, level INT, target_column TEXT, target_value TEXT);
      INSERT INTO tech (name, category, level, target_column, target_value) VALUES
        ('Colony: Minimal', 'planetology', 2, 'colonizable_env', 'minimal'),
        ('Terraforming', 'planetology', 2, 'terraform_level', '1'),
        ('Colony: Barren', 'planetology', 3, 'colonizable_env', 'barren'),
        ('Terraforming II', 'planetology', 3, 'terraform_level', '2');
    `;
    const parsed = parseSchemaForConstants(sql);
    expect(parsed.terraformLevels).toEqual([
      { level: 0, worstEnv: '' },
      { level: 1, worstEnv: 'minimal' },
      { level: 2, worstEnv: 'barren' },
    ]);
    expect(generateConstants(parsed)).toContain('"minimal"');
  });

  it('parses real schema terraform mapping', () => {
    const parsed = parseSchemaForConstants(REAL_SCHEMA_SQL);
    expect(parsed.terraformLevels.map((row) => row.worstEnv)).toEqual([
      '',
      'minimal',
      'barren',
      'tundra',
      'dead',
      'inferno',
      'toxic',
      'radiated',
      '',
    ]);
  });

  it('derives colony ship PP cost and planet special multipliers', () => {
    const sql = `
      CREATE TABLE ship_hull_sizes (name TEXT, slots INT, base_cost INT, base_hp INT);
      INSERT INTO ship_hull_sizes (name, slots, base_cost, base_hp) VALUES
        ('tiny', 2, 50, 10),
        ('small', 4, 100, 20),
        ('medium', 8, 200, 40),
        ('large', 16, 400, 80);
      CREATE TABLE ship_components (name TEXT, slot_cost INT, production_cost INT, min_hull_size TEXT, effects TEXT);
      INSERT INTO ship_components (name, slot_cost, production_cost, min_hull_size, effects) VALUES
        ('ftl_drive', 2, 100, 'small', '{"ftl":true}'),
        ('colony_base', 8, 500, 'medium', '{"colonize":true}');
      CREATE TABLE default_ship_designs (name TEXT, hull_size TEXT, components TEXT);
      INSERT INTO default_ship_designs (name, hull_size, components) VALUES
        ('Colony Ship', 'large', '["ftl_drive","colony_base"]');
      CREATE TABLE planet_specials (special TEXT, bonus_factor DOUBLE, applied_to TEXT, prob_cutoff INT, description TEXT);
      INSERT INTO planet_specials (special, bonus_factor, applied_to, prob_cutoff, description) VALUES
        ('none', 1, 'gdp', 100, 'No special'),
        ('rich', 2, 'gdp', 93, 'Rich'),
        ('poor', 0.66, 'gdp', 6, 'Poor');
    `;
    const parsed = parseSchemaForConstants(sql);
    // large rank 3 -> FTL 100 * 3^2 = 900; hull 400 + 900 + 500 = 1800
    expect(parsed.colonyShipPpCost).toBe(1800);
    expect(parsed.planetSpecials).toEqual([
      { special: 'none', bonus_factor: 1 },
      { special: 'rich', bonus_factor: 2 },
      { special: 'poor', bonus_factor: 0.66 },
    ]);
    const output = generateConstants(parsed);
    expect(output).toContain('COLONY_SHIP_PP_COST = 1800');
    expect(output).toContain('"rich": 2');
  });

  it('derives planetary defense reference stats from the default Battleship', () => {
    const parsed = parseSchemaForConstants(REAL_SCHEMA_SQL);
    expect(parsed.planetaryDefenseReference).toEqual({
      hull: 'huge',
      weaponSlots: 8,
      armorSlots: 4,
      shieldSlots: 1,
      fallbackWeapon: 'weapon_laser',
      fallbackArmor: 'armor_plating',
      fallbackHp: 240,
      fallbackAttack: 16,
      fallbackShield: 0,
    });
  });

  it('sums mixed weapon, armor, and shield component effects on the reference Battleship', () => {
    const sql = `
      CREATE TABLE ship_hull_sizes (name TEXT, slots INT, base_cost INT, base_hp INT);
      INSERT INTO ship_hull_sizes (name, slots, base_cost, base_hp) VALUES
        ('huge', 32, 320, 160);
      CREATE TABLE ship_components (name TEXT, slot_cost INT, production_cost INT, min_hull_size TEXT, effects TEXT);
      INSERT INTO ship_components (name, slot_cost, production_cost, min_hull_size, effects) VALUES
        ('ftl_drive', 8, 100, 'small', '{"ftl":true}'),
        ('weapon_laser', 2, 40, NULL, '{"attack":2}'),
        ('weapon_missile', 2, 55, NULL, '{"attack":4}'),
        ('armor_plating', 2, 40, NULL, '{"hp_bonus":20}'),
        ('armor_improved', 2, 60, NULL, '{"hp_bonus":40}'),
        ('shield_deflector', 2, 80, NULL, '{"shield":1}'),
        ('shield_barrier', 2, 140, NULL, '{"shield":4}');
      CREATE TABLE default_ship_designs (name TEXT, hull_size TEXT, components TEXT);
      INSERT INTO default_ship_designs (name, hull_size, components) VALUES
        ('Battleship', 'huge', '["ftl_drive","weapon_laser","weapon_missile","armor_plating","armor_improved","shield_deflector","shield_barrier"]');
      CREATE TABLE game_config (config_key TEXT, value DOUBLE);
      INSERT INTO game_config (config_key, value) VALUES ('planetary_defense_shield_slots', 2);
      CREATE TABLE planet_specials (special TEXT, bonus_factor DOUBLE, applied_to TEXT, prob_cutoff INT, description TEXT);
    `;
    const parsed = parseSchemaForConstants(sql);
    expect(parsed.planetaryDefenseReference).toEqual({
      hull: 'huge',
      weaponSlots: 2,
      armorSlots: 2,
      shieldSlots: 2,
      fallbackWeapon: 'weapon_laser',
      fallbackArmor: 'armor_plating',
      fallbackHp: 220,
      fallbackAttack: 6,
      fallbackShield: 5,
    });
  });

  it('derives colony ship cost and specials from the real schema', () => {
    const parsed = parseSchemaForConstants(REAL_SCHEMA_SQL);
    expect(parsed.colonyShipPpCost).toBe(1800);
    const multipliers = Object.fromEntries(
      parsed.planetSpecials.map((row) => [row.special, row.bonus_factor])
    );
    expect(multipliers).toMatchObject({
      none: 1,
      poor: 0.66,
      rich: 2,
      hostile: 0.5,
      fertile: 1.5,
    });
  });
});

describe('generateRlObservationConfig', () => {
  it('emits canonical slider and planet ordering from the real schema', () => {
    const parsed = parseSchemaForConstants(REAL_SCHEMA_SQL);
    const config = JSON.parse(generateRlObservationConfig(parsed)) as {
      sliderKeys: string[];
      planetEnvironments: string[];
      planetSizes: string[];
      planetSpecials: string[];
    };
    expect(config.sliderKeys).toEqual([
      'shipResources',
      'defenseResources',
      'industryResources',
      'ecoResources',
      'researchResources',
    ]);
    expect(config.planetEnvironments[0]).toBe('radiated');
    expect(config.planetEnvironments.at(-1)).toBe('gaia');
    expect(config.planetSizes).toEqual(['tiny', 'small', 'medium', 'large', 'huge']);
    expect(config.planetSpecials).toContain('inspiring');
  });
});
