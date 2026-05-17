/**
 * In-memory SQLite database adapter for integration tests.
 *
 * Re-exports `createSqlitePool` from `sqlitePool.ts` — that module is the
 * single source of truth for schema DDL, seed data, and MySQL→SQLite
 * translation.  Tests only need to call `createTestDb()` to get a pool shim
 * that is compatible with the `mysql2/promise` interface used by the repos.
 *
 * Usage:
 *   import { createTestDb } from './__tests__/testDb.js';
 *   let pool = createTestDb();
 *   vi.mock('../db/connection.js', () => ({ pool }));
 */

export { createSqlitePool as createTestDb, type SqlitePool as TestPool } from '../db/sqlitePool.js';
