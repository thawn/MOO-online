import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Global setup: delete the stale E2E SQLite database so that schema changes
 * from schema.sql take effect.  The CREATE TABLE IF NOT EXISTS guard means
 * existing columns won't be dropped, but new columns will be present only
 * on a fresh create.
 */
export default async function globalSetup() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const e2eDbPath = path.resolve(__dirname, '../server/mooo-e2e.db');
  try {
    fs.unlinkSync(e2eDbPath);
  } catch {
    // File doesn't exist — first run or already cleaned
  }
}
