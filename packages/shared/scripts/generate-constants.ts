/**
 * Codegen: schema.sql seed data -> packages/shared/src/config/generatedConstants.ts
 *
 * Parses INSERT statements from schema.sql and generates TypeScript constants
 * for game configuration values and game mechanics data.
 *
 * Run via: tsx scripts/generate-constants.ts --schema ../server/db/schema.sql
 *         (or set MOOO_SCHEMA_PATH)
 */

import { existsSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { SLIDER_KEYS } from '../src/config/sliderKeys.js';
import { computeDesignProductionCost } from '../src/config/shipCost.js';
import { resolveSchemaPath, readSchemaFile } from './schemaInput.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const OUTPUT_PATH = resolve(__dirname, '../src/config/generatedConstants.ts');
export const RL_CONFIG_OUTPUT = resolve(__dirname, '../../ai-rl/src/observation_config.json');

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

type ParsedRow = Record<string, string>;

/** Parse INSERT ... VALUES(...) into column-keyed row records. */
function parseInsert(sql: string): { table: string; rows: ParsedRow[] } | null {
  const tableMatch = sql.match(/^\s*INSERT\s+(?:OR\s+)?(?:IGNORE\s+)?INTO\s+(\w+)/i);
  if (!tableMatch) return null;
  const table = tableMatch[1];

  const colMatch = sql.match(/\(\s*([^)]+)\s*\)\s*VALUES/is);
  if (!colMatch) {
    throw new Error(`INSERT INTO ${table} must specify a column list`);
  }
  const columns = colMatch[1].split(',').map((c) => c.trim());

  const valuesMatch = sql.match(/\bVALUES\s*([\s\S]*)$/i);
  if (!valuesMatch) return null;
  const rows = parseValuesClause(valuesMatch[1]).map((values) => {
    if (values.length !== columns.length) {
      throw new Error(
        `INSERT INTO ${table} has ${values.length} values for ${columns.length} columns`
      );
    }
    return Object.fromEntries(columns.map((column, i) => [column, values[i]]));
  });

  return { table, rows };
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
  planetSpecials: Array<{ special: string; bonus_factor: number }>;
  terraformLevels: Array<{ level: number; worstEnv: string }>;
  treatyConfig: Array<{
    treaty_type: string;
    acceptance_threshold: number;
    breaking_penalty: number;
    formation_bonus: number;
  }>;
  colonyShipPpCost: number;
  planetaryDefenseReference: {
    hull: string;
    weaponSlots: number;
    armorSlots: number;
    shieldSlots: number;
    fallbackWeapon: string;
    fallbackArmor: string;
    fallbackHp: number;
    fallbackAttack: number;
    fallbackShield: number;
  };
}

export function parseSchemaForConstants(sql: string): ParsedSchema {
  const result: ParsedSchema = {
    planetEnvironments: [],
    gameConfig: [],
    techCategories: [],
    shipHullSizes: [],
    planetSizes: [],
    planetSpecials: [],
    terraformLevels: [],
    treatyConfig: [],
    colonyShipPpCost: 0,
    // Documented fallback when the reference Battleship design is absent.
    planetaryDefenseReference: {
      hull: 'huge',
      weaponSlots: 0,
      armorSlots: 0,
      shieldSlots: 0,
      fallbackWeapon: 'weapon_laser',
      fallbackArmor: 'armor_plating',
      fallbackHp: 0,
      fallbackAttack: 0,
      fallbackShield: 0,
    },
  };

  let pos = 0;
  const tableRows = new Map<string, ParsedRow[]>();

  while (pos < sql.length) {
    const insert = extractInsert(sql, pos);
    if (!insert) {
      const nextInsert = sql.indexOf('INSERT', pos);
      if (nextInsert === -1 || nextInsert === pos) break;
      pos = nextInsert;
      continue;
    }

    const parsed = parseInsert(insert.sql);
    if (parsed) {
      const existing = tableRows.get(parsed.table) ?? [];
      tableRows.set(parsed.table, existing.concat(parsed.rows));
    }
    pos = insert.endPos;
  }

  // ── planet_environments ──
  for (const row of tableRows.get('planet_environments') ?? []) {
    result.planetEnvironments.push({
      environment: unquote(row.environment),
      population_factor: parseFloat(unquote(row.population_factor)),
      tier: unquote(row.tier),
      terraform_order: parseInt(unquote(row.terraform_order), 10),
    });
  }
  result.planetEnvironments.sort((a, b) => a.terraform_order - b.terraform_order);

  // ── game_config ──
  for (const row of tableRows.get('game_config') ?? []) {
    result.gameConfig.push({
      key: unquote(row.config_key),
      value: parseFloat(unquote(row.value)),
    });
  }

  // ── tech categories (distinct values, in schema order) ──
  const techRows = tableRows.get('tech') ?? [];
  const categorySet = new Set<string>();
  for (const row of techRows) {
    categorySet.add(unquote(row.category));
  }
  result.techCategories = [...categorySet];

  // ── ship_hull_sizes (ordered by id, which is insertion order) ──
  const hullRows = tableRows.get('ship_hull_sizes') ?? [];
  const hullCosts = new Map<string, number>();
  const hullOrder = new Map<string, number>();
  hullRows.forEach((row, i) => {
    const name = unquote(row.name);
    result.shipHullSizes.push({ name, order: i });
    hullOrder.set(name, i);
    hullCosts.set(name, parseFloat(unquote(row.base_cost ?? '0')));
  });

  // ── colony ship production cost from default_ship_designs ──
  const componentCosts = new Map<string, number>();
  const componentEffects = new Map<string, Record<string, unknown>>();
  for (const row of tableRows.get('ship_components') ?? []) {
    const name = unquote(row.name);
    componentCosts.set(name, parseFloat(unquote(row.production_cost ?? '0')));
    try {
      componentEffects.set(
        name,
        JSON.parse(unquote(row.effects ?? '{}')) as Record<string, unknown>
      );
    } catch {
      componentEffects.set(name, {});
    }
  }
  const colonyDesign = (tableRows.get('default_ship_designs') ?? []).find(
    (row) => unquote(row.name) === 'Colony Ship'
  );
  if (colonyDesign && hullCosts.has(unquote(colonyDesign.hull_size))) {
    const hullSize = unquote(colonyDesign.hull_size);
    let components: string[] = [];
    try {
      components = JSON.parse(unquote(colonyDesign.components)) as string[];
    } catch {
      components = [];
    }
    result.colonyShipPpCost = computeDesignProductionCost({
      hullBaseCost: hullCosts.get(hullSize)!,
      hullRank: hullOrder.get(hullSize) ?? 0,
      components,
      componentCost: (component) => componentCosts.get(component) ?? 0,
    });
  }

  // ── planetary defense reference derived from the default Battleship design ──
  const battleshipDesign = (tableRows.get('default_ship_designs') ?? []).find(
    (row) => unquote(row.name) === 'Battleship'
  );
  if (battleshipDesign) {
    const hull = unquote(battleshipDesign.hull_size);
    let components: string[] = [];
    try {
      components = JSON.parse(unquote(battleshipDesign.components)) as string[];
    } catch {
      components = [];
    }
    const hullRow = (tableRows.get('ship_hull_sizes') ?? []).find(
      (row) => unquote(row.name) === hull
    );
    const weaponComponents = components.filter((name) => name.startsWith('weapon_'));
    const armorComponents = components.filter((name) => name.startsWith('armor_'));
    const shieldComponents = components.filter((name) => name.startsWith('shield_'));
    const fallbackWeapon = weaponComponents[0] ?? 'weapon_laser';
    const fallbackArmor = armorComponents[0] ?? 'armor_plating';
    const weaponAttack = weaponComponents.reduce(
      (sum, name) => sum + Number(componentEffects.get(name)?.attack ?? 0),
      0
    );
    const armorHp = armorComponents.reduce(
      (sum, name) => sum + Number(componentEffects.get(name)?.hp_bonus ?? 0),
      0
    );
    const shieldSlots =
      result.gameConfig.find((gc) => gc.key === 'planetary_defense_shield_slots')?.value ??
      shieldComponents.length;
    const shieldValue = shieldComponents.reduce(
      (sum, name) => sum + Number(componentEffects.get(name)?.shield ?? 0),
      0
    );
    result.planetaryDefenseReference = {
      hull,
      weaponSlots: weaponComponents.length,
      armorSlots: armorComponents.length,
      shieldSlots,
      fallbackWeapon,
      fallbackArmor,
      fallbackHp: parseFloat(unquote(hullRow?.base_hp ?? '0')) + armorHp,
      fallbackAttack: weaponAttack,
      fallbackShield: shieldValue,
    };
  }

  // ── planet_sizes (ordered by schema insertion order) ──
  for (const row of tableRows.get('planet_sizes') ?? []) {
    result.planetSizes.push(unquote(row.size));
  }

  // ── planet_specials ──
  for (const row of tableRows.get('planet_specials') ?? []) {
    result.planetSpecials.push({
      special: unquote(row.special),
      bonus_factor: parseFloat(unquote(row.bonus_factor)),
    });
  }

  // ── terraform level -> worst environment mapping ──
  // Colony tech rows unlock an environment at a given tech level. Terraforming
  // tech rows use the same tech level (but store the terraform level in
  // target_value), so join the two seed tables by tech level.
  const colonyEnvByLevel = new Map<number, string>();
  for (const row of techRows) {
    if (unquote(row.target_column) === 'colonizable_env') {
      const level = parseInt(unquote(row.level), 10);
      colonyEnvByLevel.set(level, unquote(row.target_value));
    }
  }

  const terraformRows = techRows
    .filter((row) => unquote(row.target_column) === 'terraform_level')
    .map((row) => ({
      level: parseInt(unquote(row.target_value), 10),
      techLevel: parseInt(unquote(row.level), 10),
    }))
    .filter((row) => Number.isFinite(row.level) && row.level >= 0);

  const maxTerraformLevel = Math.max(0, ...terraformRows.map((row) => row.level));
  const worstEnvByLevel = Array<string>(maxTerraformLevel + 1).fill('');
  for (const row of terraformRows) {
    worstEnvByLevel[row.level] = colonyEnvByLevel.get(row.techLevel) ?? '';
  }
  result.terraformLevels = worstEnvByLevel.map((worstEnv, level) => ({ level, worstEnv }));

  // ── treaty_config ──
  for (const row of tableRows.get('treaty_config') ?? []) {
    result.treatyConfig.push({
      treaty_type: unquote(row.treaty_type),
      acceptance_threshold: parseFloat(unquote(row.acceptance_threshold)),
      breaking_penalty: parseInt(unquote(row.breaking_penalty), 10),
      formation_bonus: parseFloat(unquote(row.formation_bonus)),
    });
  }

  return result;
}

// ── TypeScript emitter ──────────────────────────────────────────────────────────

/** Generate the shared Python RL observation configuration JSON. */
export function generateRlObservationConfig(schema: ParsedSchema): string {
  return (
    JSON.stringify(
      {
        sliderKeys: SLIDER_KEYS,
        planetEnvironments: schema.planetEnvironments.map((row) => row.environment),
        planetSizes: schema.planetSizes,
        planetSpecials: schema.planetSpecials.map((row) => row.special),
      },
      null,
      2
    ) + '\n'
  );
}

export function writeRlObservationConfig(schema: ParsedSchema): boolean {
  // The RL package can be excluded from container build contexts; only write
  // the JSON config when the target package is present.
  // Formatting is owned by this generator; the file is listed in .prettierignore
  // so Prettier doesn't rewrite it back to a different layout.
  if (!existsSync(resolve(RL_CONFIG_OUTPUT, '..'))) return false;
  const output = generateRlObservationConfig(schema);
  writeFileSync(RL_CONFIG_OUTPUT, output, 'utf8');
  return true;
}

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
  const maxTerraformLevel = Math.max(0, ...schema.terraformLevels.map((tl) => tl.level));
  const tfArray = Array<string>(maxTerraformLevel + 1).fill('');
  for (const tl of schema.terraformLevels) {
    if (tl.level >= 0) {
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

  // ── PLANET_SPECIAL_MULTIPLIERS ──
  const specialMultipliers = Object.fromEntries(
    schema.planetSpecials.map((s) => [s.special, s.bonus_factor])
  );
  lines.push(
    '/** Planet special -> bonus_factor, derived from planet_specials */',
    'export const PLANET_SPECIAL_MULTIPLIERS: Record<string, number> = ' +
      JSON.stringify(specialMultipliers, null, 2)
        .split('\n')
        .map((l) => '  ' + l)
        .join('\n') +
      ';',
    ''
  );

  // ── COLONY_SHIP_PP_COST ──
  lines.push(
    '/** Production cost of the default Colony Ship design, derived from schema */',
    `export const COLONY_SHIP_PP_COST = ${schema.colonyShipPpCost};`,
    ''
  );

  // ── PLANETARY_DEFENSE_REFERENCE ──
  lines.push(
    '/** Planetary defense reference stats derived from the default Battleship design */',
    'export const PLANETARY_DEFENSE_REFERENCE = ' +
      JSON.stringify(schema.planetaryDefenseReference, null, 2)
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
  const { schemaPath } = resolveSchemaPath();
  const schemaSql = readSchemaFile(schemaPath);
  const parsed = parseSchemaForConstants(schemaSql);
  const output = generateConstants(parsed);
  writeFileSync(OUTPUT_PATH, output, 'utf8');
  const wroteRlConfig = writeRlObservationConfig(parsed);

  console.log(`Generated ${OUTPUT_PATH}`);
  if (wroteRlConfig) console.log(`Generated ${RL_CONFIG_OUTPUT}`);
  console.log(`  environments: ${parsed.planetEnvironments.length}`);
  console.log(`  game_config: ${parsed.gameConfig.length}`);
  console.log(`  tech_categories: ${parsed.techCategories.length}`);
  console.log(`  hull_sizes: ${parsed.shipHullSizes.length}`);
  console.log(`  planet_sizes: ${parsed.planetSizes.length}`);
  console.log(`  terraform_levels: ${parsed.terraformLevels.length}`);
  console.log(`  treaty_config: ${parsed.treatyConfig.length}`);
  console.log(`  planet_specials: ${parsed.planetSpecials.length}`);
  console.log(`  colony_ship_pp_cost: ${parsed.colonyShipPpCost}`);
}
