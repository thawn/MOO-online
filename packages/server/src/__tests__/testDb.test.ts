import { describe, it, expect } from 'vitest';
import { pool, resetAutoIncrement } from '../db/connection.js';
import { getTestPool } from './testDb.js';

describe('global test database fixture', () => {
  it('exposes the active pool through the mocked connection module', () => {
    expect(pool).toBe(getTestPool());
  });

  it('starts with an empty runtime table', async () => {
    const first = await pool.execute('SELECT COUNT(*) AS count FROM player_techs');
    expect(Number((first[0] as Array<{ count: number }>)[0].count)).toBe(0);
    await pool.execute('INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)', [1, 1]);
  });

  it('provides a fresh database for the next test', async () => {
    const [rows] = await pool.execute('SELECT COUNT(*) AS count FROM player_techs');
    expect(Number((rows as Array<{ count: number }>)[0].count)).toBe(0);
    await expect(resetAutoIncrement('player_techs')).resolves.toBeUndefined();
  });
});
