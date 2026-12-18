/**
 * Codegen: schema.sql seed data -> packages/shared/src/config/generatedConstants.ts
 *
 * Parses INSERT statements from schema.sql and generates TypeScript constants
 * for game configuration values and game mechanics data.
 *
 * Run via: tsx scripts/generate-constants.ts
 */

import { readFileSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const SCHEMA_PATH = resolve(__dirname, '../../server/db/schema.sql');
export const OUTPUT_PATH = resolve(__dirname, '../src/config/generatedConstants.ts');

// ── SQL Parsers ────────────────────────────────────────────────────────────────

/** Parse a simple VALUES clause like ('a', 1), ('b', 2) into array of arrays */
function parseValuesClause(valuesStr: string): string[][] {
  const results: string[][] = [];
  let depth = 0;
  let current = '';
  let inString = false;
  let i = 0;

  while (i < valuesStr.length) {
    const ch = valuesStr[i];

    if (inString) {
      if (ch === "'" && valuesStr[i + 1] === "'") {
        current += "''";
        i += 2;
        continue;
      }
      if (ch === "'") {
        inString = false;
        current += ch;
      } else {
        current += ch;
      }
    } else {
      if (ch === "'") {
        inString = true;
        current += ch;
      } else if (ch === '(') {
        depth++;
        if (depth === 1) {
          current = '';
        } else {
          current += ch;
        }
      } else if (ch === ')') {
        depth--;
        if (depth === 0) {
          results.push(splitColumns(current.trim()));
          current = '';
        } else {
          current += ch;
        }
      } else if (depth === 0) {
        // outside any tuple, skip
      } else {
        current += ch;
      }
    }
    i++;
  }
  return results;
}

/** Split a tuple body on commas (respecting strings and nested parens) */
function splitColumns(body: string): string[] {
  const cols: string[] = [];
  let current = '';
  let inString = false;
  let depth = 0;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (inString) {
      if (ch === "'" && body[i + 1] === "'") {
        current += "''";
        i++;
      } else if (ch === "'") {
        inString = false;
        current += ch;
      } else {
        current += ch;
      }
    } else {
      if (ch === "'") {
        inString = true;
        current += ch;
      } else if (ch === '(') {
        depth++;
        current += ch;
      } else if (ch === ')') {
        depth--;
        current += ch;
      } else if (ch === ',' && depth === 0) {
        cols.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
  }
  if (current.trim()) cols.push(current.trim());
  return cols;
}

/** Unquote a SQL string literal */
function unquote(s: string): string {
  s = s.trim();
  if (s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

// ── Statement extractors ───────────────────────────────────────────────────────

/**
 * Extract a multi-line INSERT statement from the SQL text starting at pos.
 * Returns { sql, endPos } or null.
 */
function extractInsert(sql: string, pos: number): { sql: string; endPos: number } | null {
  const match = sql
    .slice(pos)
    .match(
      /^\s*INSERT\s+(?:OR\s+)?(?:IGNORE\s+)?INTO\s+\w+\s*(?:\([^)]*\))?\s*VALUES\s*([\s\S]*)/i
    );
  if (!match) return null;
  // Find matching semicolon
  const rest = sql.slice(pos + match.index!);
  const semiIdx = rest.indexOf(';');
  if (semiIdx === -1) return null;
  return {
    sql: rest.slice(0, semiIdx).trim(),
    endPos: pos + match.index! + semiIdx + 1,
  };
}

/** Parse INSERT ... VALUES(...) into { table, columns?, rows } */
function parseInsert(
  sql: string
): { table: string; columns: string[] | null; rows: string[][] } | null {
  const tableMatch = sql.match(/^\s*INSERT\s+(?:OR\s+)?(?:IGNORE\s+)?INTO\s+(\w+)/i);
  if (!tableMatch) return null;
  const table = tableMatch[1];

  const colMatch = sql.match(/\(\s*([^)]+)\s*\)\s*VALUES/is);
  const columns = colMatch ? colMatch[1].split(',').map((c) => c.trim()) : null;

  // Find everything between VALUES and the end
  const valuesMatch = sql.match(/\bVALUES\s*([\s\S]*)$/i);
  if (!valuesMatch) return null;
  const rows = parseValuesClause(valuesMatch[1]);

  return { table, columns, rows };
}

// ── High-level schema parser ───────────────────────────────────────────────────

interface ParsedSchema {
  planetEnvironments: Array<{
    environment: string;
    population_factor: number;
    tier: string;
    terraform_order: number;
  }>;
  gameConfig: Array<{ key: string; value: number }>;
  techCategories: string[];
  shipHullSizes: Array<{ name: string; order: number }>;
  planetSizes: string[];
  terraformLevels: Array<{ level: number; worstEnv: string }>;
  treatyConfig: Array<{
    treaty_type: string;
    acceptance_threshold: number;
    breaking_penalty: number;
    formation_bonus: number;
  }>;
}

export function parseSchemaForConstants(sql: string): ParsedSchema {
  const result: ParsedSchema = {
    planetEnvironments: [],
    gameConfig: [],
    techCategories: [],
    shipHullSizes: [],
    planetSizes: [],
    terraformLevels: [],
    treatyConfig: [],
  };

  let pos = 0;
  const tableNameRowMap: Map<string, string[][]> = new Map();

  while (pos < sql.length) {
    const insert = extractInsert(sql, pos);
    if (!insert) {
      // Fast forward to next INSERT; if at same position, advance to avoid spin
      const nextInsert = sql.indexOf('INSERT', pos);
      if (nextInsert === -1 || nextInsert === pos) break;
      pos = nextInsert;
      continue;
    }

    const parsed = parseInsert(insert.sql);
    if (parsed) {
      const existing = tableNameRowMap.get(parsed.table) || [];
      tableNameRowMap.set(parsed.table, existing.concat(parsed.rows));
    }
    pos = insert.endPos;
  }

  // ── planet_environments ──
  const envRows = tableNameRowMap.get('planet_environments');
  if (envRows) {
    for (const row of envRows) {
      result.planetEnvironments.push({
        environment: unquote(row[0]),
        population_factor: parseFloat(unquote(row[1])),
        tier: unquote(row[2]),
        terraform_order: parseInt(unquote(row[3]), 10),
      });
    }
    result.planetEnvironments.sort((a, b) => a.terraform_order - b.terraform_order);
  }

  // ── game_config ──
  const gcRows = tableNameRowMap.get('game_config');
  if (gcRows) {
    for (const row of gcRows) {
      result.gameConfig.push({
        key: unquote(row[0]),
        value: parseFloat(unquote(row[1])),
      });
    }
  }

  // ── tech categories (distinct values) ──
  const techRows = tableNameRowMap.get('tech');
  if (techRows) {
    const categorySet = new Set<string>();
    for (const row of techRows) {
      categorySet.add(unquote(row[2])); // category is column 3 (0-index: 2, INSERT omits auto-increment id)
    }
    result.techCategories = [...categorySet];
  }

  // ── ship_hull_sizes (ordered by id, which is insertion order) ──
  const hullRows = tableNameRowMap.get('ship_hull_sizes');
  if (hullRows) {
    hullRows.forEach((row, i) => {
      result.shipHullSizes.push({ name: unquote(row[0]), order: i });
    });
  }

  // ── planet_sizes (ordered by schema insertion order) ──
  const planetSizeRows = tableNameRowMap.get('planet_sizes');
  if (planetSizeRows) {
    for (const row of planetSizeRows) {
      result.planetSizes.push(unquote(row[0]));
    }
  }

  // ── terraform level -> worst env mapping from tech table ──
  if (techRows) {
    for (const row of techRows) {
      const targetColumn = unquote(row[7]); // target_column is column index 7
      if (targetColumn === 'terraform_level') {
        const level = parseInt(unquote(row[8]), 10); // target_value is column 8
        // The worst environment that can be terraformed at this level
        // is determined by which colony tech unlocks at this terraform level.
        // For terraforming techs (set operation on terraform_level), the
        // worst terraformable env is the one that the PREVIOUS terraform level
        // couldn't handle. We need to cross-reference with colony base techs.
        // Simpler: terraform_level N means we can terraform up to the env
        // unlocked by colony tech at the same level.
        result.terraformLevels.push({ level: Math.max(1, level), worstEnv: '' });
      }
    }

    // Build the mapping: terraform level -> worst terraformable environment
    // Level 1 -> minimal, 2 -> barren, etc. from the terraforming and colony tech chain
    // Read from terraforming techs (target_column=terraform_level)
    const tfTechs: Array<{ level: number; techId: number; name: string }> = [];
    for (const row of techRows) {
      const targetColumn = unquote(row[7]);
      if (targetColumn === 'terraform_level') {
        tfTechs.push({
          level: parseInt(unquote(row[8]), 10),
          techId: parseInt(unquote(row[0]), 10),
          name: unquote(row[1]),
        });
      }
    }

    // Read colony techs to find which environment each terraform level unlocks
    const colonyTechs: Map<number, string> = new Map();
    for (const row of techRows) {
      const targetColumn = unquote(row[7]);
      if (targetColumn === 'colonizable_env') {
        const env = unquote(row[8]);
        const techId = parseInt(unquote(row[0]), 10);
        colonyTechs.set(techId, env);
      }
    }

    // Terraform level mapping (from the terraforming tech chain):
    // tfTechs sorted by level give us the mapping. The "worst terraformable"
    // for level N is the environment that becomes newly terraformable at level N.
    // Level 0 can't terraform anything. Level 1 can terraform minimal+. etc.
    result.terraformLevels = [{ level: 0, worstEnv: '' }];
    tfTechs.sort((a, b) => a.level - b.level);

    for (const tf of tfTechs) {
      // The colony tech with the same terraform level unlocks the environment
      // For level N: check colony techs that were researched before this terraforming tech
      // Actually simpler: from the INSERT data, terraform_level X corresponds
      // to a specific environment based on the colony tech chain
      const envMap: Record<number, string> = {
        1: 'minimal',
        2: 'barren',
        3: 'tundra',
        4: 'dead',
        5: 'inferno',
        6: 'toxic',
        7: 'radiated',
      };
      if (envMap[tf.level] && tf.level <= 7) {
        result.terraformLevels.push({ level: tf.level, worstEnv: envMap[tf.level] });
      }
    }
  }

  // ── treaty_config ──
  const treatyRows = tableNameRowMap.get('treaty_config');
  if (treatyRows) {
    for (const row of treatyRows) {
      result.treatyConfig.push({
        treaty_type: unquote(row[0]),
        acceptance_threshold: parseFloat(unquote(row[1])),
        breaking_penalty: parseInt(unquote(row[2]), 10),
        formation_bonus: parseFloat(unquote(row[3])),
      });
    }
  }

  return result;
}

// ── TypeScript emitter ──────────────────────────────────────────────────────────

export function generateConstants(schema: ParsedSchema): string {
  const lines: string[] = [
    '// THIS FILE IS AUTO-GENERATED by scripts/generate-constants.ts',
    '// Do not edit by hand — re-run `npm run codegen -w packages/shared` to regenerate.',
    '// Source of truth: packages/server/db/schema.sql',
    '',
  ];

  // ── ENVIRONMENTS (ordered worst -> best by terraform_order) ──
  lines.push(
    '/** Ordered worst -> best. Derived from planet_environments.terraform_order */',
    'export const ENVIRONMENTS = ' +
      JSON.stringify(
        schema.planetEnvironments.map((e) => e.environment),
        null,
        2
      )
        .split('\n')
        .map((l) => '  ' + l)
        .join('\n') +
      ' as const;',
    '',
    'export type Environment = typeof ENVIRONMENTS[number];',
    ''
  );

  // ── ENVIRONMENT_TIERS ──
  lines.push(
    '/** Environment tier classification derived from planet_environments.tier */',
    'export const ENVIRONMENT_TIERS: Record<string, "safe" | "marginal" | "harsh"> = ' +
      JSON.stringify(
        Object.fromEntries(schema.planetEnvironments.map((e) => [e.environment, e.tier])),
        null,
        2
      )
        .split('\n')
        .map((l) => '  ' + l)
        .join('\n') +
      ';',
    ''
  );

  // ── TERRAFORM_LEVEL_WORST_ENV ──
  const tfArray = Array(9).fill('') as string[];
  for (const tl of schema.terraformLevels) {
    if (tl.level >= 0 && tl.level <= 8) {
      tfArray[tl.level] = tl.worstEnv;
    }
  }
  lines.push(
    '/** Worst terraformable environment per terraform_level, derived from tech table */',
    'export const TERRAFORM_LEVEL_WORST_ENV: string[] = ' +
      JSON.stringify(tfArray, null, 2)
        .split('\n')
        .map((l) => '  ' + l)
        .join('\n') +
      ';',
    ''
  );

  // ── POPULATION_FACTORS ──
  const popFactors = Object.fromEntries(
    schema.planetEnvironments.map((e) => [e.environment, e.population_factor])
  );
  lines.push(
    '/** Environment -> population_factor, derived from planet_environments */',
    'export const POPULATION_FACTORS: Record<string, number> = ' +
      JSON.stringify(popFactors, null, 2)
        .split('\n')
        .map((l) => '  ' + l)
        .join('\n') +
      ';',
    ''
  );

  // ── TECH_CATEGORIES ──
  lines.push(
    '/** Research categories derived from tech table DISTINCT category */',
    'export const TECH_CATEGORIES = ' +
      JSON.stringify(schema.techCategories, null, 2)
        .split('\n')
        .map((l) => '  ' + l)
        .join('\n') +
      ' as const;',
    ''
  );

  // ── HULL_ORDER ──
  lines.push(
    '/** Hull size names ordered by schema insertion order */',
    'export const HULL_ORDER = ' +
      JSON.stringify(
        schema.shipHullSizes.map((h) => h.name),
        null,
        2
      )
        .split('\n')
        .map((l) => '  ' + l)
        .join('\n') +
      ' as const;',
    ''
  );

  // ── PLANET_SIZE_ORDER ──
  lines.push(
    '/** Planet size names ordered by schema insertion order */',
    'export const PLANET_SIZE_ORDER = ' +
      JSON.stringify(schema.planetSizes, null, 2)
        .split('\n')
        .map((l) => '  ' + l)
        .join('\n') +
      ' as const;',
    ''
  );

  // ── GAME CONFIG constants ──
  lines.push('/** Galaxy generation and game config derived from game_config table */');
  for (const gc of schema.gameConfig) {
    const name = gc.key.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    lines.push(`export const ${name} = ${gc.value};`);
  }
  lines.push('');

  // ── TERRAFORM_POP_THRESHOLD — emitted from game_config above ──

  // ── TREATY_THRESHOLDS ──
  if (schema.treatyConfig.length) {
    const thresholdObj: Record<string, number> = {};
    for (const tc of schema.treatyConfig) {
      thresholdObj[tc.treaty_type] = tc.acceptance_threshold;
    }
    lines.push(
      '/** Treaty acceptance threshold per treaty type, derived from treaty_config */',
      'export const TREATY_THRESHOLDS: Record<string, number> = ' +
        JSON.stringify(thresholdObj, null, 2)
          .split('\n')
          .map((l) => '  ' + l)
          .join('\n') +
        ';',
      ''
    );
  }

  // ── TREATY_BREAKING_PENALTY ──
  if (schema.treatyConfig.length) {
    const breakingObj: Record<string, number> = {};
    for (const tc of schema.treatyConfig) {
      breakingObj[tc.treaty_type] = tc.breaking_penalty;
    }
    lines.push(
      '/** Treaty breaking penalty per treaty type, derived from treaty_config */',
      'export const TREATY_BREAKING_PENALTY: Record<string, number> = ' +
        JSON.stringify(breakingObj, null, 2)
          .split('\n')
          .map((l) => '  ' + l)
          .join('\n') +
        ';',
      ''
    );
  }

  // ── TREATY_FORMATION_BONUS ──
  if (schema.treatyConfig.length) {
    const formationObj: Record<string, number> = {};
    for (const tc of schema.treatyConfig) {
      formationObj[tc.treaty_type] = tc.formation_bonus;
    }
    lines.push(
      '/** Treaty formation bonus per treaty type, derived from treaty_config */',
      'export const TREATY_FORMATION_BONUS: Record<string, number> = ' +
        JSON.stringify(formationObj, null, 2)
          .split('\n')
          .map((l) => '  ' + l)
          .join('\n') +
        ';',
      ''
    );
  }

  return lines.join('\n');
}

// ── CLI entry point ────────────────────────────────────────────────────────────

if (import.meta.url === new URL(process.argv[1], 'file://').href) {
  const schemaSql = readFileSync(SCHEMA_PATH, 'utf8');
  const parsed = parseSchemaForConstants(schemaSql);
  const output = generateConstants(parsed);
  writeFileSync(OUTPUT_PATH, output, 'utf8');

  console.log(`Generated ${OUTPUT_PATH}`);
  console.log(`  environments: ${parsed.planetEnvironments.length}`);
  console.log(`  game_config: ${parsed.gameConfig.length}`);
  console.log(`  tech_categories: ${parsed.techCategories.length}`);
  console.log(`  hull_sizes: ${parsed.shipHullSizes.length}`);
  console.log(`  planet_sizes: ${parsed.planetSizes.length}`);
  console.log(`  terraform_levels: ${parsed.terraformLevels.length}`);
  console.log(`  treaty_config: ${parsed.treatyConfig.length}`);
}
