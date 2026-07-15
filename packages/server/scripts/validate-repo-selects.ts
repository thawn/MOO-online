/**
 * Repo query validator: checks that every SELECT ... FROM <table> query in
 * repository files includes ALL columns defined for that table in the schema.
 *
 * Uses the auto-generated TABLE_COLUMNS map as ground truth.
 *
 * Run via: tsx scripts/validate-repo-selects.ts
 * Exits 0 if all queries are complete, exits 1 with details on violations.
 */

import { readFileSync, readdirSync, statSync } from 'fs';
import { resolve, dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { TABLE_COLUMNS } from '@mooo/shared/types';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPOS_DIR = resolve(__dirname, '../src/db/repositories');

// ── SQL SELECT parser ────────────────────────────────────────────────────────

/**
 * Find all SELECT statements in source code (template literals, string literals).
 * Returns { sql, line } for each.
 */
function findSelectStatements(source: string): Array<{ sql: string; line: number }> {
  const results: Array<{ sql: string; line: number }> = [];

  // Match template literals (backtick strings) — handles multi-line
  const templateRegex = /`([\s\S]*?)`/g;
  let match;

  while ((match = templateRegex.exec(source)) !== null) {
    const inner = match[1];
    const pos = match.index;
    const line = source.substring(0, pos).split('\n').length;

    // Skip if not a SQL statement (too short, not starting with SELECT/UPDATE/INSERT)
    if (inner.trim().length < 3) continue;

    const trimmed = inner.trim();
    if (/^SELECT\s/i.test(trimmed)) {
      // Extract the actual SQL, removing ${...} template expressions
      const sql = trimmed.replace(/\$\{[^}]*\}/g, '?');
      results.push({ sql, line });
    }
  }

  return results;
}

/**
 * Extract column list constants from source (e.g. `const SELECT_COLS = 'id, name, ...'`).
 * Must run BEFORE findSelectStatements because both match backtick strings.
 */
function extractColumnConstants(source: string): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  // Match `const SELECT_COLS = \`id, name, owner_id\``
  const regex = /const\s+(\w*select_cols\w*)\s*=\s*`([\s\S]*?)`\s*;/gi;
  let match;
  while ((match = regex.exec(source)) !== null) {
    const constName = match[1];
    const cols = match[2]
      .split(',')
      .map((c: string) =>
        c
          .trim()
          .replace(/^\w+\.\s*/, '')
          .trim()
      )
      .filter((c: string) => c.length > 0);
    result[constName] = cols;
  }
  return result;
}

/**
 * Resolve ${CONST_NAME} references in SQL columns part using column constants.
 * Returns resolved column string or null if contains unresolvable constants.
 */
function _resolveColumns(
  colsPart: string,
  _columnConstants: Record<string, string[]>
): string | null {
  // Find ${CONST_NAME} patterns (these were ${SELECT_COLS} before being replaced by findSelectStatements)
  // Since findSelectStatements replaces ${...} with ?, we need to check the original source
  return colsPart;
}

/**
 * Parse "SELECT ... FROM <table>" to extract table name and selected columns.
 * Returns { table, columns } or null if not parseable or should be skipped.
 *
 * Skips:
 * - Subqueries with aliased tables (SELECT f.id FROM fleets f)
 * - Multi-table FROM (cross joins)
 */
function parseSelect(
  source: string,
  sql: string,
  columnConstants: Record<string, string[]>
): { table: string; columns: string[] } | null {
  const trimmed = sql.trim();

  // Match SELECT <cols> FROM <table> — handle multi-line
  const match = trimmed.match(/^SELECT\s+(.+)\s+FROM\s+(\w+)/is);
  if (!match) return null;

  const colsPart = match[1].trim();
  const table = match[2].toLowerCase();

  // Skip if the FROM clause has multiple tables (comma-separated cross join)
  const fromClause = trimmed.match(/FROM\s+(.+)/is);
  if (fromClause) {
    const fromContent = fromClause[1].trim();
    // Check for comma-separated tables (not column aliases)
    if (fromContent.includes(',')) {
      return null;
    }
  }

  // Skip if columns have table qualifications (e.g., "f.id", "s.id")
  // — this is a subquery or JOIN, not a full-row fetch
  if (/\w+\.\w+/.test(colsPart) && !/\$\{/.test(colsPart)) {
    return null;
  }

  // Handle SELECT * — this is fine (selects all)
  if (/^\*\s*(AS\s+\w+\s*,?\s*)*$/i.test(colsPart)) {
    return { table, columns: ['*'] };
  }

  // Check for ? placeholders — means there was a ${CONST_NAME} that was replaced.
  // Look in original source for the const reference to resolve it.
  if (colsPart.includes('?')) {
    // Find the template literal in source that contains this SQL snippet
    // Look for ${CONST_NAME} in the source around the SQL
    for (const [constName, cols] of Object.entries(columnConstants)) {
      if (source.includes(`\${${constName}}`)) {
        return { table, columns: cols };
      }
    }
  }

  // Parse column list — split on commas, trim, remove aliases
  const columns = colsPart
    .split(',')
    .map((c: string) => {
      // Remove aliases: "col AS alias" or "col alias"
      c = c.replace(/\s+AS\s+\w+$/i, '').trim();
      // Remove table qualifiers: "t.col" → "col"
      c = c.replace(/^\w+\./, '');
      // Remove window functions and aggregates that reference other tables
      return c.trim();
    })
    .filter((c: string) => c.length > 0);

  return { table, columns };
}

// ── Validation ────────────────────────────────────────────────────────────────

interface Violation {
  file: string;
  line: number;
  table: string;
  missing: string[];
  selected: string[];
}

function validateRepos(): Violation[] {
  const violations: Violation[] = [];

  // Walk the repos directory
  const repoFiles = getTsFiles(REPOS_DIR);

  for (const filePath of repoFiles) {
    const source = readFileSync(filePath, 'utf8');
    const columnConstants = extractColumnConstants(source);
    const selects = findSelectStatements(source);

    for (const { sql, line } of selects) {
      const parsed = parseSelect(source, sql, columnConstants);
      if (!parsed) continue;

      const { table, columns } = parsed;
      const expectedCols = TABLE_COLUMNS[table];
      if (!expectedCols) continue; // Table not in our schema — skip

      // SELECT * is fine — selects everything
      if (columns[0] === '*') continue;

      // Check for missing columns
      const selected = new Set(columns.map((c: string) => c.toLowerCase()));
      const missing = expectedCols.filter((col: string) => !selected.has(col.toLowerCase()));

      if (missing.length > 0) {
        violations.push({
          file: filePath,
          line,
          table,
          missing,
          selected: Array.from(selected),
        });
      }
    }
  }

  return violations;
}

function getTsFiles(dir: string): string[] {
  const files: string[] = [];
  const entries = readdirSync(dir);

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const st = statSync(fullPath);

    if (st.isDirectory()) {
      files.push(...getTsFiles(fullPath));
    } else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts')) {
      files.push(fullPath);
    }
  }

  return files;
}

// ── CLI entry point ──────────────────────────────────────────────────────────

const violations = validateRepos();

if (violations.length === 0) {
  console.log('✅ All repo SELECT queries include every column from schema');
  process.exit(0);
}

console.error(`\n❌ Found ${violations.length} SELECT queries with missing columns:\n`);

for (const v of violations) {
  const relPath = v.file.replace(process.cwd(), '.');
  console.error(`${relPath}:${v.line}`);
  console.error(`  Table: ${v.table}`);
  console.error(`  Missing columns: ${v.missing.join(', ')}`);
  console.error(`  Selected columns: ${v.selected.join(', ')}`);
  console.error('');
}

process.exit(1);
