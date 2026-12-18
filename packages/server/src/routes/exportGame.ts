import type { FastifyInstance } from 'fastify';
import { pool } from '../db/connection.js';
import { config } from '../config.js';
import { REPLAY_VERSION, type GameSnapshot } from '@mooo/shared';
import { withTransaction } from '../db/transaction.js';
import {
  AUTO_INCREMENT_RUNTIME_TABLES,
  RUNTIME_TABLE_COLUMNS,
  RUNTIME_TABLES,
  RUNTIME_TABLES_DELETE_ORDER,
  type RuntimeTable,
} from '../db/runtimeTables.js';

export const REPLAY_SCHEMA_VERSION = REPLAY_VERSION;

type Row = Record<string, unknown>;

const TEXT_COLUMNS: Partial<Record<RuntimeTable, Set<string>>> = {
  players: new Set([
    'name',
    'color',
    'species',
    'homeworld_name',
    'optimal_env',
    'empire_focus',
    'colonizable_env',
    'status',
  ]),
  stars: new Set(['type', 'name', 'system_focus', 'defend_only_owners']),
  planets: new Set(['name', 'environment', 'size', 'special', 'focus', 'lockedSliders']),
  ship_designs: new Set(['name', 'hull_size', 'components']),
  fleets: new Set(['name']),
  ships: new Set(['name', 'location_type']),
  player_research_allocation: new Set(['research_focus', 'locked_categories']),
  player_treaties: new Set(['treaty_type']),
  player_diplomatic_states: new Set(['techs_shared']),
  battle_results: new Set(['json_blob']),
};

function normalizeRow(table: RuntimeTable, row: Row): Row {
  const textColumns = TEXT_COLUMNS[table];
  const normalized: Row = {};
  for (const column of RUNTIME_TABLE_COLUMNS[table]) {
    const value = row[column];
    if (value === null || value === undefined) {
      normalized[column] = null;
    } else if (textColumns?.has(column)) {
      normalized[column] = String(value);
    } else {
      normalized[column] = Number(value);
    }
  }
  return normalized;
}

export async function exportGameRoute(app: FastifyInstance) {
  // ── Export: dump every runtime row verbatim via SELECT * ───────────
  app.get('/api/export_game', async (_request, reply) => {
    const tableRows = {} as Record<RuntimeTable, Row[]>;
    for (const table of RUNTIME_TABLES) {
      const [rows] = await pool.execute(`SELECT * FROM ${table}`);
      tableRows[table] = (Array.isArray(rows) ? rows : []).map((row) =>
        normalizeRow(table, row as Row)
      );
    }

    const players = tableRows.players;
    const turn = Math.max(0, ...players.map((row) => Number(row.turn ?? 0)));
    const snapshot = {
      version: REPLAY_SCHEMA_VERSION,
      turn,
      ...tableRows,
    } as unknown as GameSnapshot;

    return reply.send(snapshot);
  });

  // ── Import full game state ────────────────────────────────────────
  app.post('/api/import_game', async (request, reply) => {
    const body = request.body as GameSnapshot;

    if (!body || typeof body.version !== 'number' || body.version !== REPLAY_SCHEMA_VERSION) {
      return reply.status(400).send({ message: 'Invalid replay snapshot' });
    }

    await withTransaction(pool, async (conn) => {
      for (const table of RUNTIME_TABLES_DELETE_ORDER) {
        await conn.execute(`DELETE FROM ${table}`);
        if (config.dbDriver === 'sqlite' && AUTO_INCREMENT_RUNTIME_TABLES.has(table)) {
          await conn.execute('DELETE FROM sqlite_sequence WHERE name = ?', [table]);
        }
      }

      for (const table of RUNTIME_TABLES) {
        const columns = RUNTIME_TABLE_COLUMNS[table];
        const placeholders = columns.map(() => '?').join(', ');
        const insertSql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;
        const rows = ((body as unknown as Record<string, unknown>)[table] ?? []) as Row[];
        for (const row of rows) {
          const values = columns.map((column) => row[column] ?? null);
          await conn.execute(insertSql, values);
        }
      }
    });

    return reply.send({ ok: true });
  });
}
