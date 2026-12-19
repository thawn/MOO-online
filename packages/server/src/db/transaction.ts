import { AsyncLocalStorage } from 'node:async_hooks';
import type { QueryResult, FieldPacket } from 'mysql2/promise';

export interface TransactionConnection {
  beginTransaction(): Promise<void>;
  execute<T extends QueryResult = QueryResult>(
    sql: string,
    params?: any[]
  ): Promise<[T, FieldPacket[]]>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  release(): void;
}

export interface PoolWithTransactions {
  getConnection(): Promise<TransactionConnection>;
}

const transactionContext = new AsyncLocalStorage<TransactionConnection>();

export function getActiveTransactionConnection(): TransactionConnection | undefined {
  return transactionContext.getStore();
}

export async function withTransaction<T>(
  pool: PoolWithTransactions,
  fn: (conn: TransactionConnection) => Promise<T>
): Promise<T> {
  const active = getActiveTransactionConnection();
  if (active) {
    return fn(active);
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await transactionContext.run(conn, () => fn(conn));
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
