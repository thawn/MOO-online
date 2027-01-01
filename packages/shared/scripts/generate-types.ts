/**
 * Codegen: schema.sql → packages/shared/src/types/generated.ts
 *
 * Uses @rmp135/sql-ts (node API) to introspect a temporary in-memory SQLite
 * database seeded from schema.sql, then writes TypeScript interfaces.
 *
 * Run via: tsx scripts/generate-types.ts --schema ../server/db/schema.sql
 *         (or set MOOO_SCHEMA_PATH)
 */

import { writeFileSync, unlinkSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { tmpdir } from 'os';
import { join } from 'path';
import Database from 'better-sqlite3';
import { Client, type Config } from '@rmp135/sql-ts';
import knex from 'knex';
import { translateSchema } from '../src/schema.js';
import {
  parseSchemaForConstants,
  generateConstants,
  writeRlObservationConfig,
  OUTPUT_PATH as CONSTANTS_OUTPUT,
  RL_CONFIG_OUTPUT,
} from './generate-constants.js';
import { resolveSchemaPath, readSchemaFile } from './schemaInput.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const OUTPUT_PATH = resolve(__dirname, '../src/types/generated.ts');

// Tables to emit — skip pure lookup/seed tables
export const EMIT_TABLES = new Set([
  'species',
  'players',
  'tech',
  'planets',
  'stars',
  'ships',
  'ship_build_queue',
  'explored_stars',
  'ship_designs',
  'default_ship_designs',
  'ship_hull_sizes',
  'ship_components',
  'fleets',
  'player_techs',
  'player_research_allocation',
  'player_treaties',
  'player_diplomatic_states',
  'player_tributes',
  'pending_treaty_offers',
  'player_treaty_tracking',
  'ai_diplomatic_intents',
  'ai_attack_campaigns',
  'battle_results',
]);

/**
 * Generate TypeScript interfaces from a SQL schema string.
 *
 * Creates a temporary SQLite database, applies the MySQL→SQLite translation,
 * introspects the schema via @rmp135/sql-ts, and returns the TypeScript source
 * as a string (without writing any files).
 *
 * Also returns a TABLE_COLUMNS map (table → column[]) usable by repo-query
 * validation and auto-generated column lists.
 *
 * @param schemaSql  Raw MySQL SQL source (e.g. contents of schema.sql).
 * @param emitTables Set of table names to include in the output.
 * @returns          TypeScript source string with auto-gen banner prepended.
 */
export type TableColumnValueType = 'text' | 'number';

export async function generateTypes(
  schemaSql: string,
  emitTables: Set<string> = EMIT_TABLES
): Promise<{
  source: string;
  tableColumns: Record<string, string[]>;
  tableColumnTypes: Record<string, Record<string, TableColumnValueType>>;
}> {
  const statements = translateSchema(schemaSql);

  const tmpDb = join(tmpdir(), `mooo-codegen-${Date.now()}.db`);
  try {
    // Seed the temp DB using better-sqlite3
    const bsdb = new Database(tmpDb);
    bsdb.pragma('foreign_keys = OFF');
    for (const stmt of statements) {
      // Skip INSERT seed data — not needed for schema introspection
      if (/^\s*INSERT\s+OR\s+IGNORE/i.test(stmt)) continue;
      bsdb.exec(stmt);
    }
    bsdb.close();

    // Connect via knex (better-sqlite3 dialect) for @rmp135/sql-ts
    const db = knex({
      client: 'better-sqlite3',
      connection: { filename: tmpDb },
      useNullAsDefault: true,
    });

    try {
      const config: Config = {
        client: 'better-sqlite3',
        connection: { filename: tmpDb },
        useNullAsDefault: true,
        interfaceNameFormat: '${table}Row',
        tableNameCasing: 'pascal',
        singularTableNames: false,
        globalOptionality: 'required',
      };

      const client = Client.fromConfig(config)
        .fetchDatabase(db)
        .mapTables((table) => {
          if (!emitTables.has(table.name)) {
            return { ...table, columns: [] };
          }
          return table;
        });

      // Extract column mapping before generating TS output
      const database = await client.toObject();
      const tableColumns: Record<string, string[]> = {};
      const tableColumnTypes: Record<string, Record<string, TableColumnValueType>> = {};
      for (const schema of database.schemas) {
        for (const table of schema.tables) {
          if (emitTables.has(table.name) && table.columns.length > 0) {
            tableColumns[table.name] = table.columns.map((c) => c.name);
            tableColumnTypes[table.name] = Object.fromEntries(
              table.columns.map((column) => {
                const baseType = String(column.type ?? '')
                  .toLowerCase()
                  .replace(/\(.*/, '')
                  .trim();
                const isText = /text|char|clob|json/.test(baseType);
                return [column.name, isText ? 'text' : 'number'] as const;
              })
            );
          }
        }
      }

      const tableColumnTypesJson = JSON.stringify(tableColumnTypes, null, 2);
      const tableColumnTypesLines = tableColumnTypesJson.split('\n').map((l) => '  ' + l);
      const tableColumnTypesInner = tableColumnTypesLines.slice(1, -1).join('\n');
      const tableColumnTypesTs = [
        '/** Auto-generated: table name → column value kind for snapshot normalization. */',
        "export const TABLE_COLUMN_TYPES: Record<string, Record<string, 'text' | 'number'>> = {",
        tableColumnTypesInner,
        '};',
        '',
      ].join('\n');

      const typescript = await client.toTypescript();

      const banner = [
        '// THIS FILE IS AUTO-GENERATED by scripts/generate-types.ts',
        '// Do not edit by hand — re-run `npm run codegen -w packages/shared` to regenerate.',
        '// Source of truth: packages/server/db/schema.sql',
        '',
      ].join('\n');

      // Generate TABLE_COLUMNS constant
      const tableColumnsJson = JSON.stringify(tableColumns, null, 2);
      const tableColumnsLines = tableColumnsJson.split('\n').map((l) => '  ' + l);
      // Remove the outer braces from JSON since we're embedding in a TS const
      const tableColumnsInner = tableColumnsLines.slice(1, -1).join('\n');
      const tableColumnsTs = [
        '/** Auto-generated: table name → column names. Used by repo query validation. */',
        'export const TABLE_COLUMNS: Record<string, string[]> = {',
        tableColumnsInner,
        '};',
        '',
      ].join('\n');

      const cleaned = typescript
        .replace(/\/\*[\s\S]*?\*\/\s*/g, '') // remove sql-ts block comment header
        .replace(/export interface \w+ \{\s*\}/g, '') // remove empty interfaces (filtered tables)
        .replace(/\n{3,}/g, '\n\n') // collapse multiple blank lines
        .trim();

      return {
        source: banner + tableColumnsTs + tableColumnTypesTs + cleaned + '\n',
        tableColumns,
        tableColumnTypes,
      };
    } finally {
      await db.destroy();
    }
  } finally {
    try {
      unlinkSync(tmpDb);
    } catch {}
  }
}

// ── CLI entry point ───────────────────────────────────────────────────────────
// Only run when executed directly (not when imported by tests).

if (import.meta.url === new URL(process.argv[1], 'file://').href) {
  const { schemaPath } = resolveSchemaPath();
  const schemaSql = readSchemaFile(schemaPath);

  // Generate TypeScript interfaces from schema DDL
  const { source: typeOutput, tableColumns } = await generateTypes(schemaSql);
  writeFileSync(OUTPUT_PATH, typeOutput, 'utf8');
  console.log(`Generated ${OUTPUT_PATH}`);
  for (const [t, cols] of Object.entries(tableColumns)) {
    console.log(`  ${t} (${cols.length} columns)`);
  }

  // Generate game constants from schema seed data
  const parsed = parseSchemaForConstants(schemaSql);
  const constantsOutput = generateConstants(parsed);
  writeFileSync(CONSTANTS_OUTPUT, constantsOutput, 'utf8');
  const wroteRlConfig = writeRlObservationConfig(parsed);
  console.log(`Generated ${CONSTANTS_OUTPUT}`);
  if (wroteRlConfig) console.log(`Generated ${RL_CONFIG_OUTPUT}`);
  console.log(`  environments: ${parsed.planetEnvironments.length}`);
  console.log(`  game_config: ${parsed.gameConfig.length}`);
}
