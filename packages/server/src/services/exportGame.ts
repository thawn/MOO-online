import { pool } from '../db/connection.js';
import {
  REPLAY_VERSION,
  isValidGameSnapshot,
  RUNTIME_TABLES,
  type GameSnapshot,
  type RuntimeTableRowMap,
} from '@mooo/shared';
import {
  RUNTIME_TABLE_COLUMNS,
  RUNTIME_TABLE_COLUMN_TYPES,
  type RuntimeTable,
} from '../db/runtimeTables.js';
import { clearRuntimeTables } from '../db/resetRuntime.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

type Row = Record<string, any>;
type NormalizedRow = Record<string, any>;

function normalizeRow(table: RuntimeTable, row: Row): NormalizedRow {
  const columnTypes = RUNTIME_TABLE_COLUMN_TYPES[table];
  const normalized: NormalizedRow = {};
  for (const column of RUNTIME_TABLE_COLUMNS[table]) {
    const value = row[column];
    if (value === null || value === undefined) {
      normalized[column] = null;
    } else if (columnTypes[column] === 'text') {
      normalized[column] = String(value);
    } else {
      normalized[column] = Number(value);
    }
  }
  return normalized;
}

function normalizeTable(table: 'players', rows: Row[]): RuntimeTableRowMap['players'][];
function normalizeTable(table: 'stars', rows: Row[]): RuntimeTableRowMap['stars'][];
function normalizeTable(table: 'planets', rows: Row[]): RuntimeTableRowMap['planets'][];
function normalizeTable(table: 'ship_designs', rows: Row[]): RuntimeTableRowMap['ship_designs'][];
function normalizeTable(table: 'fleets', rows: Row[]): RuntimeTableRowMap['fleets'][];
function normalizeTable(table: 'ships', rows: Row[]): RuntimeTableRowMap['ships'][];
function normalizeTable(
  table: 'explored_stars',
  rows: Row[]
): RuntimeTableRowMap['explored_stars'][];
function normalizeTable(
  table: 'ship_build_queue',
  rows: Row[]
): RuntimeTableRowMap['ship_build_queue'][];
function normalizeTable(table: 'player_techs', rows: Row[]): RuntimeTableRowMap['player_techs'][];
function normalizeTable(
  table: 'player_research_allocation',
  rows: Row[]
): RuntimeTableRowMap['player_research_allocation'][];
function normalizeTable(
  table: 'player_treaties',
  rows: Row[]
): RuntimeTableRowMap['player_treaties'][];
function normalizeTable(
  table: 'player_diplomatic_states',
  rows: Row[]
): RuntimeTableRowMap['player_diplomatic_states'][];
function normalizeTable(
  table: 'player_tributes',
  rows: Row[]
): RuntimeTableRowMap['player_tributes'][];
function normalizeTable(
  table: 'pending_treaty_offers',
  rows: Row[]
): RuntimeTableRowMap['pending_treaty_offers'][];
function normalizeTable(
  table: 'player_treaty_tracking',
  rows: Row[]
): RuntimeTableRowMap['player_treaty_tracking'][];
function normalizeTable(
  table: 'ai_diplomatic_intents',
  rows: Row[]
): RuntimeTableRowMap['ai_diplomatic_intents'][];
function normalizeTable(
  table: 'ai_attack_campaigns',
  rows: Row[]
): RuntimeTableRowMap['ai_attack_campaigns'][];
function normalizeTable(
  table: 'battle_results',
  rows: Row[]
): RuntimeTableRowMap['battle_results'][];
function normalizeTable(table: RuntimeTable, rows: Row[]): any[] {
  return rows.map((row) => normalizeRow(table, row));
}

/** Build a replay-compatible snapshot of the full runtime game state. */
export async function buildGameSnapshot(): Promise<GameSnapshot> {
  const rowsByTable: Partial<Record<RuntimeTable, Row[]>> = {};
  for (const table of RUNTIME_TABLES) {
    const [rows] = await pool.execute(`SELECT * FROM ${table}`);
    rowsByTable[table] = (Array.isArray(rows) ? rows : []) as Row[];
  }

  const players = normalizeTable('players', rowsByTable.players ?? []);
  const stars = normalizeTable('stars', rowsByTable.stars ?? []);
  const planets = normalizeTable('planets', rowsByTable.planets ?? []);
  const ship_designs = normalizeTable('ship_designs', rowsByTable.ship_designs ?? []);
  const fleets = normalizeTable('fleets', rowsByTable.fleets ?? []);
  const ships = normalizeTable('ships', rowsByTable.ships ?? []);
  const explored_stars = normalizeTable('explored_stars', rowsByTable.explored_stars ?? []);
  const ship_build_queue = normalizeTable('ship_build_queue', rowsByTable.ship_build_queue ?? []);
  const player_techs = normalizeTable('player_techs', rowsByTable.player_techs ?? []);
  const player_research_allocation = normalizeTable(
    'player_research_allocation',
    rowsByTable.player_research_allocation ?? []
  );
  const player_treaties = normalizeTable('player_treaties', rowsByTable.player_treaties ?? []);
  const player_diplomatic_states = normalizeTable(
    'player_diplomatic_states',
    rowsByTable.player_diplomatic_states ?? []
  );
  const player_tributes = normalizeTable('player_tributes', rowsByTable.player_tributes ?? []);
  const pending_treaty_offers = normalizeTable(
    'pending_treaty_offers',
    rowsByTable.pending_treaty_offers ?? []
  );
  const player_treaty_tracking = normalizeTable(
    'player_treaty_tracking',
    rowsByTable.player_treaty_tracking ?? []
  );
  const ai_diplomatic_intents = normalizeTable(
    'ai_diplomatic_intents',
    rowsByTable.ai_diplomatic_intents ?? []
  );
  const ai_attack_campaigns = normalizeTable(
    'ai_attack_campaigns',
    rowsByTable.ai_attack_campaigns ?? []
  );
  const battle_results = normalizeTable('battle_results', rowsByTable.battle_results ?? []);

  const turn = Math.max(0, ...players.map((row) => Number(row.turn ?? 0)));
  return {
    version: REPLAY_VERSION,
    turn,
    players,
    stars,
    planets,
    ship_designs,
    fleets,
    ships,
    explored_stars,
    ship_build_queue,
    player_techs,
    player_research_allocation,
    player_treaties,
    player_diplomatic_states,
    player_tributes,
    pending_treaty_offers,
    player_treaty_tracking,
    ai_diplomatic_intents,
    ai_attack_campaigns,
    battle_results,
  };
}

/** Validate and atomically replace the full runtime game state. */
export async function importGameSnapshot(body: unknown): Promise<ServiceResult<{ ok: true }>> {
  if (!isValidGameSnapshot(body) || body.version !== REPLAY_VERSION) {
    return fail(400, 'Invalid replay snapshot');
  }

  await withTransaction(pool as unknown as PoolWithTransactions, async (conn) => {
    await clearRuntimeTables(conn);
    for (const table of RUNTIME_TABLES) {
      const columns = RUNTIME_TABLE_COLUMNS[table];
      const placeholders = columns.map(() => '?').join(', ');
      const insertSql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;
      const rows = body[table] as unknown as Row[];
      for (const row of rows) {
        const values = columns.map((column) => row[column] ?? null);
        await conn.execute(insertSql, values);
      }
    }
  });

  return ok({ ok: true });
}
