import type {
  AiAttackCampaignsRow,
  AiDiplomaticIntentsRow,
  BattleResultsRow,
  FleetsRow,
  PlanetsRow,
  PlayersRow,
  PlayerDiplomaticStatesRow,
  PlayerResearchAllocationRow,
  PlayerTechsRow,
  PlayerTreatiesRow,
  PlayerTributesRow,
  PendingTreatyOffersRow,
  PlayerTreatyTrackingRow,
  StarsRow,
  ShipsRow,
  ShipDesignsRow,
  ShipBuildQueueRow,
  ExploredStarsRow,
} from './generated.js';

/**
 * Schema version for replay/export snapshots.
 */
export const REPLAY_VERSION = 8;

/** Row type for every table included in a runtime snapshot. */
export interface RuntimeTableRowMap {
  players: PlayersRow;
  stars: StarsRow;
  planets: PlanetsRow;
  ship_designs: ShipDesignsRow;
  fleets: FleetsRow;
  ships: ShipsRow;
  explored_stars: ExploredStarsRow;
  ship_build_queue: ShipBuildQueueRow;
  player_techs: PlayerTechsRow;
  player_research_allocation: PlayerResearchAllocationRow;
  player_treaties: PlayerTreatiesRow;
  player_diplomatic_states: PlayerDiplomaticStatesRow;
  player_tributes: PlayerTributesRow;
  pending_treaty_offers: PendingTreatyOffersRow;
  player_treaty_tracking: PlayerTreatyTrackingRow;
  ai_diplomatic_intents: AiDiplomaticIntentsRow;
  ai_attack_campaigns: AiAttackCampaignsRow;
  battle_results: BattleResultsRow;
}

/** Dependency-safe order for inserts, exports, and replay validation. */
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
] as const satisfies readonly (keyof RuntimeTableRowMap)[];

export type RuntimeTable = (typeof RUNTIME_TABLES)[number];

type MissingRuntimeTableRows = Exclude<keyof RuntimeTableRowMap, RuntimeTable>;
const _runtimeTableRowsComplete: MissingRuntimeTableRows extends never ? true : never = true;
void _runtimeTableRowsComplete;

/** Backwards-compatible alias for the canonical runtime table tuple. */
export const REPLAY_TABLES = RUNTIME_TABLES;

/**
 * Complete snapshot of all runtime game state at a given turn.
 * Serializable to JSON, importable back into the DB.
 */
export type GameSnapshot = {
  version: typeof REPLAY_VERSION;
  turn: number;
} & {
  [T in RuntimeTable]: RuntimeTableRowMap[T][];
};

/**
 * A replay file is an array of snapshots, one per turn.
 * Turn 0 is the initial state right after galaxy generation.
 */
export type ReplayFile = GameSnapshot[];

export function isValidGameSnapshot(value: unknown): value is GameSnapshot {
  if (!value || typeof value !== 'object') return false;
  const snapshot = value as Record<string, unknown>;
  if (snapshot.version !== REPLAY_VERSION) return false;
  if (typeof snapshot.turn !== 'number' || !Number.isFinite(snapshot.turn)) return false;
  for (const table of RUNTIME_TABLES) {
    if (!Array.isArray(snapshot[table])) return false;
  }
  return true;
}

export function validateReplayFile(value: unknown): ReplayFile {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error('Replay file must contain at least one snapshot');
  }
  for (let i = 0; i < value.length; i++) {
    if (!isValidGameSnapshot(value[i])) {
      throw new Error(
        `Invalid replay snapshot at turn index ${i} (expected version ${REPLAY_VERSION})`
      );
    }
  }
  return value as ReplayFile;
}

export function parseReplayFile(text: string): ReplayFile {
  return validateReplayFile(JSON.parse(text));
}
