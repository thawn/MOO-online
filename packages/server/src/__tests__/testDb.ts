/**
 * In-memory SQLite database adapter for integration tests.
 *
 * Re-exports `createSqlitePool` from `sqlitePool.ts` — that module is the
 * single source of truth for schema DDL, seed data, and MySQL→SQLite
 * translation.  Test setup installs a lazy, per-test active pool exposed to
 * modules through the mocked `db/connection.js`; tests can also access it
 * directly via `getTestPool()` / `resetTestPool()`.
 */

import { createSqlitePool, type SqlitePool } from '../db/sqlitePool.js';

export const createTestDb = createSqlitePool;
export type TestPool = SqlitePool;

let activePool: TestPool | null = null;

export function getTestPool(): TestPool {
  if (!activePool) activePool = createSqlitePool();
  return activePool;
}

export function resetTestPool(): TestPool {
  closeTestPool();
  activePool = createSqlitePool();
  return activePool;
}

export function closeTestPool(): void {
  if (activePool) {
    activePool.close();
    activePool = null;
  }
}
