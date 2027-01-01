import { describe, it, expect, beforeAll } from 'vitest';
import { readSchemaSql } from '../../src/schema.js';
import { generateTypes, EMIT_TABLES } from '../generate-types.js';

// Read the real schema once for all tests
const SCHEMA_SQL = readSchemaSql();

// Run generateTypes once and share the result across the suite — it spins up
// a temp SQLite DB so we don't want to repeat the work per test.
let output: string;
let tableColumns: Record<string, string[]>;
let tableColumnTypes: Record<string, Record<string, 'text' | 'number'>>;
beforeAll(async () => {
  const result = await generateTypes(SCHEMA_SQL);
  output = result.source;
  tableColumns = result.tableColumns;
  tableColumnTypes = result.tableColumnTypes;
}, 30_000);

describe('generateTypes', () => {
  describe('banner', () => {
    it('starts with the auto-gen warning comment', () => {
      expect(output).toMatch(/^\/\/ THIS FILE IS AUTO-GENERATED/);
    });

    it('references the source of truth', () => {
      expect(output).toContain('packages/server/db/schema.sql');
    });

    it('does not contain the sql-ts default block comment', () => {
      expect(output).not.toMatch(/\/\*[\s\S]*?This file was generated/);
    });
  });

  describe('emitted tables', () => {
    it('emits an interface for every table in EMIT_TABLES', () => {
      for (const table of EMIT_TABLES) {
        // Convert snake_case to PascalCase: ship_build_queue → ShipBuildQueue
        const pascal = table
          .split('_')
          .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
          .join('');
        expect(output).toContain(`export interface ${pascal}Row {`);
      }
    });

    it('does not emit interfaces for lookup/seed tables', () => {
      const excluded = [
        'PlanetSizes',
        'PlanetEnvironments',
        'PlanetSpecials',
        'StarNames',
        'StarTypes',
      ];
      for (const name of excluded) {
        expect(output).not.toContain(`export interface ${name}Row {`);
      }
    });

    it('does not contain empty interfaces', () => {
      expect(output).not.toMatch(/export interface \w+ \{\s*\}/);
    });
  });

  describe('PlanetsRow', () => {
    it('includes all expected columns', () => {
      const cols = [
        'id',
        'star_id',
        'name',
        'environment',
        'size',
        'special',
        'max_pop',
        'owner_id',
        'industry',
        'population',
        'defense',
        'pollution',
        'focus',
        'lockedSliders',
        'shipResources',
        'defenseResources',
        'industryResources',
        'ecoResources',
        'researchResources',
      ];
      for (const col of cols) {
        expect(output).toContain(`'${col}'`);
      }
    });

    it('marks owner_id as nullable', () => {
      expect(output).toMatch(/'owner_id':\s*number \| null/);
    });

    it('marks max_pop as required (NOT NULL in schema)', () => {
      expect(output).toMatch(/'max_pop':\s*number;/);
    });
  });

  describe('PlayersRow', () => {
    it('includes all expected columns', () => {
      const cols = [
        'id',
        'name',
        'color',
        'species',
        'homeworld_name',
        'optimal_env',
        'gdp',
        'research',
        'research_per_capita',
        'industry_per_capita',
        'pop_growth',
        'waste',
        'additional_pop_cost',
        'industry_cost',
        'waste_cost',
        'defense_cost',
      ];
      for (const col of cols) {
        expect(output).toContain(`'${col}'`);
      }
    });

    it('marks id as required', () => {
      expect(output).toMatch(/'id':\s*number;/);
    });
  });

  describe('StarsRow', () => {
    it('includes x and y as required numbers', () => {
      expect(output).toMatch(/'x':\s*number;/);
      expect(output).toMatch(/'y':\s*number;/);
    });
  });

  describe('custom emitTables filter', () => {
    it('only emits interfaces for the requested tables', async () => {
      const result = await generateTypes(SCHEMA_SQL, new Set(['stars']));
      expect(result.source).toContain('export interface StarsRow {');
      expect(result.source).not.toContain('export interface PlanetsRow {');
      expect(result.source).not.toContain('export interface PlayersRow {');
    });

    it('handles a minimal inline schema with a single table', async () => {
      const minimalSchema = `
        CREATE TABLE IF NOT EXISTS widgets (
          id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
          label TEXT NOT NULL,
          weight DOUBLE,
          active INT NOT NULL DEFAULT 1
        );
      `;
      const result = await generateTypes(minimalSchema, new Set(['widgets']));
      expect(result.source).toContain('export interface WidgetsRow {');
      expect(result.source).toContain("'id'");
      expect(result.source).toContain("'label'");
      expect(result.source).toContain("'weight'");
      expect(result.source).toContain("'active'");
    });
  });

  describe('TABLE_COLUMNS', () => {
    it('emits the TABLE_COLUMNS constant in generated output', () => {
      expect(output).toContain('export const TABLE_COLUMNS:');
    });

    it('contains column mappings for all emitted tables', () => {
      for (const table of EMIT_TABLES) {
        expect(tableColumns).toHaveProperty(table);
      }
    });

    it('has correct column count for planets', () => {
      expect(tableColumns['planets'].length).toBeGreaterThan(20);
      expect(tableColumns['planets']).toContain('id');
      expect(tableColumns['planets']).toContain('star_id');
      expect(tableColumns['planets']).toContain('terraform_progress');
      expect(tableColumns['planets']).toContain('terraform_count');
    });

    it('has correct column count for players', () => {
      expect(tableColumns['players'].length).toBeGreaterThan(30);
      expect(tableColumns['players']).toContain('surrender_chance');
      expect(tableColumns['players']).toContain('xeno_friendliness');
      expect(tableColumns['players']).toContain('troop_regeneration');
    });

    it('has correct column count for ships', () => {
      expect(tableColumns['ships'].length).toBe(18);
      expect(tableColumns['ships']).toContain('is_blockading');
      expect(tableColumns['ships']).toContain('fleet_id');
      expect(tableColumns['ships']).toContain('attack_targets');
      expect(tableColumns['ships']).toContain('troops');
    });

    it('has correct column count for stars', () => {
      expect(tableColumns['stars'].length).toBe(12);
      expect(tableColumns['stars']).toContain('defend_only_owners');
      expect(tableColumns['stars']).toContain('deployment_attack_targets');
      expect(tableColumns['stars']).toContain('pd_attack_targets');
    });

    it('emits runtime and default design tables', () => {
      for (const table of [
        'player_diplomatic_states',
        'player_tributes',
        'battle_results',
        'default_ship_designs',
      ]) {
        expect(tableColumns).toHaveProperty(table);
      }
      expect(output).toContain('export interface BattleResultsRow {');
      expect(output).toContain('export interface PlayerDiplomaticStatesRow {');
      expect(output).toContain('export interface PlayerTributesRow {');
    });

    it('emits schema-derived column value kinds', () => {
      expect(output).toContain('export const TABLE_COLUMN_TYPES:');
      expect(tableColumnTypes['planets'].name).toBe('text');
      expect(tableColumnTypes['planets'].population).toBe('number');
      expect(tableColumnTypes['players'].colonizable_env).toBe('text');
      expect(tableColumnTypes['player_tributes'].remaining_payments).toBe('number');
    });

    it('includes species description and economy columns', () => {
      expect(tableColumns['species']).toContain('description');
      expect(tableColumns['species']).toContain('credits');
      expect(tableColumns['species']).toContain('credits_per_gdp');
      expect(tableColumns['players']).toContain('credits');
      expect(tableColumns['players']).toContain('credits_per_gdp');
    });
  });

  describe('output formatting', () => {
    it('does not contain three or more consecutive blank lines', () => {
      expect(output).not.toMatch(/\n{3,}/);
    });

    it('ends with a single newline', () => {
      expect(output.endsWith('\n')).toBe(true);
      expect(output.endsWith('\n\n')).toBe(false);
    });
  });
});
