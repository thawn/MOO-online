import type { QueryResult, FieldPacket } from 'mysql2/promise';

export interface TransactionConnection {
  beginTransaction(): Promise<void>;
  execute(sql: string, params?: any[]): Promise<[QueryResult, FieldPacket[]]>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  release(): void;
}

export interface PoolWithTransactions {
  getConnection(): Promise<TransactionConnection>;
}

export async function withTransaction<T>(
  pool: PoolWithTransactions,
  fn: (conn: TransactionConnection) => Promise<T>
): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
