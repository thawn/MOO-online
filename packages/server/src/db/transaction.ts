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

export class TransactionRollback<T = unknown> {
  constructor(public readonly value: T) {}
}

/** Roll back the enclosing transaction and return `value` from `withTransaction`. */
export function rollbackTransaction<T>(value: T): never {
  throw new TransactionRollback(value);
}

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
    if (err instanceof TransactionRollback) {
      return err.value as T;
    }
    throw err;
  } finally {
    conn.release();
  }
}
