import { pool } from '../db/connection.js';
import { REPLAY_VERSION, type GameSnapshot } from '@mooo/shared';
import { RUNTIME_TABLE_COLUMNS, RUNTIME_TABLES, type RuntimeTable } from '../db/runtimeTables.js';

type Row = Record<string, unknown>;

const TEXT_COLUMNS: Partial<Record<RuntimeTable, Set<string>>> = {
  players: new Set([
    'name',
    'color',
    'species',
    'homeworld_name',
    'optimal_env',
    'empire_focus',
    'empire_governor',
    'colonizable_env',
    'status',
    'ai_difficulty',
  ]),
  stars: new Set([
    'type',
    'name',
    'system_focus',
    'governor',
    'defend_only_owners',
    'pd_attack_targets',
  ]),
  planets: new Set([
    'name',
    'environment',
    'size',
    'special',
    'focus',
    'governor',
    'lockedSliders',
  ]),
  ship_designs: new Set(['name', 'hull_size', 'components']),
  fleets: new Set(['name']),
  ships: new Set(['name', 'location_type']),
  player_research_allocation: new Set(['research_focus', 'locked_categories']),
  player_treaties: new Set(['treaty_type']),
  player_diplomatic_states: new Set(['techs_shared']),
  pending_treaty_offers: new Set(['treaty_type', 'status', 'sweeteners']),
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

/** Build a replay-compatible snapshot of the full runtime game state. */
export async function buildGameSnapshot(): Promise<GameSnapshot> {
  const tableRows = {} as Record<RuntimeTable, Row[]>;
  for (const table of RUNTIME_TABLES) {
    const [rows] = await pool.execute(`SELECT * FROM ${table}`);
    tableRows[table] = (Array.isArray(rows) ? rows : []).map((row) =>
      normalizeRow(table, row as Row)
    );
  }

  const players = tableRows.players;
  const turn = Math.max(0, ...players.map((row) => Number(row.turn ?? 0)));
  return {
    version: REPLAY_VERSION,
    turn,
    ...tableRows,
  } as unknown as GameSnapshot;
}
