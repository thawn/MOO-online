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

interface TransactionState {
  connection: TransactionConnection;
}

const transactionContext = new AsyncLocalStorage<TransactionState>();
let savepointCounter = 0;

function nextSavepointName(): string {
  savepointCounter += 1;
  return `mooo_sp_${savepointCounter}`;
}

export class TransactionRollback<T = unknown> {
  constructor(public readonly value: T) {}
}

/** Roll back the enclosing transaction and return `value` from `withTransaction`. */
export function rollbackTransaction<T>(value: T): never {
  throw new TransactionRollback(value);
}

export function getActiveTransactionConnection(): TransactionConnection | undefined {
  return transactionContext.getStore()?.connection;
}

export async function withTransaction<T>(
  pool: PoolWithTransactions,
  fn: (conn: TransactionConnection) => Promise<T>
): Promise<T> {
  const active = getActiveTransactionConnection();
  if (active) {
    return withSavepoint(active, fn);
  }

  const conn = await pool.getConnection();
  const state: TransactionState = { connection: conn };
  try {
    await conn.beginTransaction();
    const result = await transactionContext.run(state, () => fn(conn));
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

async function withSavepoint<T>(
  conn: TransactionConnection,
  fn: (conn: TransactionConnection) => Promise<T>
): Promise<T> {
  const savepoint = nextSavepointName();
  await conn.execute(`SAVEPOINT ${savepoint}`);
  const state: TransactionState = { connection: conn };
  try {
    const result = await transactionContext.run(state, () => fn(conn));
    await conn.execute(`RELEASE SAVEPOINT ${savepoint}`);
    return result;
  } catch (err) {
    await conn.execute(`ROLLBACK TO SAVEPOINT ${savepoint}`);
    await conn.execute(`RELEASE SAVEPOINT ${savepoint}`);
    if (err instanceof TransactionRollback) {
      return err.value as T;
    }
    throw err;
  }
}
