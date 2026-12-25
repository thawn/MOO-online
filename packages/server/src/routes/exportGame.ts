import type { FastifyInstance } from 'fastify';
import { pool } from '../db/connection.js';
import { REPLAY_VERSION, isValidGameSnapshot } from '@mooo/shared';
import { clearRuntimeTables } from '../db/resetRuntime.js';
import { withTransaction } from '../db/transaction.js';
import { RUNTIME_TABLE_COLUMNS, RUNTIME_TABLES } from '../db/runtimeTables.js';
import { buildGameSnapshot } from '../services/exportGame.js';

export const REPLAY_SCHEMA_VERSION = REPLAY_VERSION;

type Row = Record<string, unknown>;

export async function exportGameRoute(app: FastifyInstance) {
  // ── Export: dump every runtime row verbatim via SELECT * ───────────
  app.get('/api/export_game', async (_request, reply) => {
    return reply.send(await buildGameSnapshot());
  });

  // ── Import full game state ────────────────────────────────────────
  app.post('/api/import_game', async (request, reply) => {
    const body = request.body;

    if (!isValidGameSnapshot(body) || body.version !== REPLAY_SCHEMA_VERSION) {
      return reply.status(400).send({ message: 'Invalid replay snapshot' });
    }

    await withTransaction(pool, async (conn) => {
      await clearRuntimeTables(conn);

      for (const table of RUNTIME_TABLES) {
        const columns = RUNTIME_TABLE_COLUMNS[table];
        const placeholders = columns.map(() => '?').join(', ');
        const insertSql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;
        const rows = (body[table] ?? []) as unknown as Row[];
        for (const row of rows) {
          const values = columns.map((column) => row[column] ?? null);
          await conn.execute(insertSql, values);
        }
      }
    });

    return reply.send({ ok: true });
  });
}
