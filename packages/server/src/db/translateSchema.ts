/**
 * Translates MySQL DDL/DML from schema.sql into SQLite-compatible statements.
 *
 * MySQL → SQLite translation applied:
 *  - DB management statements (DROP/CREATE DATABASE, CREATE USER, GRANT, USE)
 *    are stripped.
 *  - SQL comment lines (`--`) are stripped (prevents a leading comment from
 *    being treated as an empty statement after semicolon splitting).
 *  - `id INT NOT NULL AUTO_INCREMENT PRIMARY KEY` → `id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT`
 *    (SQLite requires the `INTEGER` keyword — not `INT` — for AUTOINCREMENT.)
 *  - `INSERT IGNORE INTO` → `INSERT OR IGNORE INTO` for idempotency
 *
 * @param mysql  Raw MySQL SQL source (e.g. contents of schema.sql).
 * @returns      Array of individual SQL statements ready to execute against SQLite.
 */
export function translateSchema(mysql: string): string[] {
  const lines = mysql.split('\n');
  const out: string[] = [];

  for (const raw of lines) {
    let line = raw;

    // Strip MySQL-only DB management lines
    if (/^\s*(DROP\s+DATABASE|CREATE\s+DATABASE|CREATE\s+USER|GRANT\s+ALL|USE\s+\w)/i.test(line)) {
      continue;
    }

    // Strip SQL comment lines (so a leading comment doesn't swallow the next statement)
    if (/^\s*--/.test(line)) continue;

    // id INT NOT NULL AUTO_INCREMENT PRIMARY KEY → INTEGER PRIMARY KEY AUTOINCREMENT
    // SQLite requires INTEGER (not INT) for AUTOINCREMENT to be valid
    line = line.replace(
      /\bid\s+INT\s+NOT\s+NULL\s+AUTO_INCREMENT\s+PRIMARY\s+KEY/gi,
      'id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT'
    );

    // INSERT IGNORE INTO → INSERT OR IGNORE INTO (idempotent seed data)
    line = line.replace(/\bINSERT\s+IGNORE\s+INTO\b/gi, 'INSERT OR IGNORE INTO');

    out.push(line);
  }

  return out
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
