import { TABLE_COLUMNS } from '@mooo/shared/types';

/** Dependency-safe order for inserts and exports. */
export const RUNTIME_TABLES = [
  'players',
  'stars',
  'planets',
  'ship_designs',
  'fleets',
  'ships',
  'explored_stars',
  'ship_build_queue',
  'player_techs',
  'player_research_allocation',
  'player_treaties',
  'player_diplomatic_states',
  'player_tributes',
  'pending_treaty_offers',
  'player_treaty_tracking',
  'ai_diplomatic_intents',
  'ai_attack_campaigns',
  'battle_results',
] as const;

export type RuntimeTable = (typeof RUNTIME_TABLES)[number];

/** Column lists come from schema-derived generated types. */
export const RUNTIME_TABLE_COLUMNS = Object.fromEntries(
  RUNTIME_TABLES.map((table) => [table, TABLE_COLUMNS[table]])
) as Record<RuntimeTable, string[]>;

/** Reverse dependency order for deletion. */
export const RUNTIME_TABLES_DELETE_ORDER: RuntimeTable[] = [...RUNTIME_TABLES].reverse();

export const AUTO_INCREMENT_RUNTIME_TABLES = new Set<RuntimeTable>(
  RUNTIME_TABLES.filter((table) => RUNTIME_TABLE_COLUMNS[table].includes('id'))
);
