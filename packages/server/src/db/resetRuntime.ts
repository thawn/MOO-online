import { config } from '../config.js';
import { pool } from './connection.js';
import {
  withTransaction,
  type PoolWithTransactions,
  type TransactionConnection,
} from './transaction.js';
import { AUTO_INCREMENT_RUNTIME_TABLES, RUNTIME_TABLES_DELETE_ORDER } from './runtimeTables.js';

export async function clearRuntimeTables(conn?: TransactionConnection): Promise<void> {
  const run = async (exec: TransactionConnection) => {
    for (const table of RUNTIME_TABLES_DELETE_ORDER) {
      await exec.execute(`DELETE FROM ${table}`);
      if (config.dbDriver === 'sqlite' && AUTO_INCREMENT_RUNTIME_TABLES.has(table)) {
        await exec.execute('DELETE FROM sqlite_sequence WHERE name = ?', [table]);
      }
    }
  };

  if (conn) {
    await run(conn);
    return;
  }

  await withTransaction(pool as unknown as PoolWithTransactions, run);
}
