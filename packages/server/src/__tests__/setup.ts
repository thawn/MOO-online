import { afterEach, beforeEach, vi } from 'vitest';
import { closeTestPool, getTestPool } from './testDb.js';

vi.mock('../db/connection.js', () => ({
  get pool() {
    return getTestPool();
  },
  async resetAutoIncrement(tableName: string) {
    await getTestPool().execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

beforeEach(() => {
  closeTestPool();
});

afterEach(() => {
  closeTestPool();
});
