import { describe, it, expect } from 'vitest';
import type { RowDataPacket } from 'mysql2/promise';
import { getTestPool } from './testDb.js';
import { rollbackTransaction, withTransaction } from '../db/transaction.js';

async function techIds(): Promise<number[]> {
  const [rows] = await getTestPool().execute<RowDataPacket[]>(
    'SELECT tech_id FROM player_techs WHERE player_id = ? ORDER BY tech_id',
    [1]
  );
  return rows.map((r) => Number(r.tech_id));
}

describe('SQLite transactions', () => {
  it('commits changes inside withTransaction', async () => {
    await withTransaction(getTestPool(), async (conn) => {
      await conn.execute('INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)', [1, 1]);
    });

    expect(await techIds()).toEqual([1]);
  });

  it('rolls back changes when withTransaction callback throws', async () => {
    await getTestPool().execute(
      'INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)',
      [1, 1]
    );

    await expect(
      withTransaction(getTestPool(), async (conn) => {
        await conn.execute('INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)', [1, 2]);
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');

    expect(await techIds()).toEqual([1]);
  });

  it('rolls back and returns a result when the callback uses rollbackTransaction', async () => {
    await getTestPool().execute(
      'INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)',
      [1, 1]
    );

    const result = await withTransaction(getTestPool(), async (conn) => {
      await conn.execute('INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)', [1, 2]);
      return rollbackTransaction({ ok: false as const, message: 'aborted' });
    });

    expect(result).toEqual({ ok: false, message: 'aborted' });
    expect(await techIds()).toEqual([1]);
  });

  it('supports explicit rollback on a connection', async () => {
    const conn = await getTestPool().getConnection();
    await conn.beginTransaction();
    await conn.execute('INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)', [1, 3]);
    await conn.rollback();
    conn.release();

    expect(await techIds()).toEqual([]);
  });

  it('rejects nested transactions and remains usable afterwards', async () => {
    const conn = await getTestPool().getConnection();
    await conn.beginTransaction();
    await expect(conn.beginTransaction()).rejects.toThrow('already active');
    await conn.execute('INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)', [1, 4]);
    await conn.commit();
    conn.release();

    expect(await techIds()).toEqual([4]);
  });

  it('commits nested transaction writes with the outer transaction', async () => {
    await withTransaction(getTestPool(), async () => {
      await getTestPool().execute(
        'INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)',
        [1, 1]
      );
      await withTransaction(getTestPool(), async () => {
        await getTestPool().execute(
          'INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)',
          [1, 2]
        );
      });
    });

    expect(await techIds()).toEqual([1, 2]);
  });

  it('rolls back only nested writes when a nested transaction throws', async () => {
    await withTransaction(getTestPool(), async () => {
      await getTestPool().execute(
        'INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)',
        [1, 1]
      );
      await expect(
        withTransaction(getTestPool(), async () => {
          await getTestPool().execute(
            'INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)',
            [1, 2]
          );
          throw new Error('nested boom');
        })
      ).rejects.toThrow('nested boom');
      await getTestPool().execute(
        'INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)',
        [1, 3]
      );
    });

    expect(await techIds()).toEqual([1, 3]);
  });

  it('rolls back nested writes and returns the marker for rollbackTransaction', async () => {
    const result = await withTransaction(getTestPool(), async () => {
      await getTestPool().execute(
        'INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)',
        [1, 1]
      );
      const inner = await withTransaction(getTestPool(), async () => {
        await getTestPool().execute(
          'INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)',
          [1, 2]
        );
        return rollbackTransaction({ ok: false as const, message: 'inner abort' });
      });
      expect(inner).toEqual({ ok: false, message: 'inner abort' });
      await getTestPool().execute(
        'INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)',
        [1, 3]
      );
      return 'outer ok';
    });

    expect(result).toBe('outer ok');
    expect(await techIds()).toEqual([1, 3]);
  });
});
