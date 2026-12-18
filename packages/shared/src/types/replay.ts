import type {
  FleetsRow,
  PlanetsRow,
  PlayersRow,
  PlayerTreatiesRow,
  StarsRow,
  ShipsRow,
  ShipDesignsRow,
  ShipBuildQueueRow,
  PlayerResearchAllocationRow,
} from './generated.js';

/**
 * Schema version for replay/export snapshots.
 */
export const REPLAY_VERSION = 2;

/** Raw DB row for explored_stars table */
export interface ExploredStarsRow {
  id: number;
  player_id: number;
  star_id: number;
}

/** Raw DB row for player_techs table */
export interface PlayerTechsRowPlain {
  player_id: number;
  tech_id: number;
}

export interface PlayerDiplomaticStatesRow {
  player_id: number;
  opponent_id: number;
  standing_score: number;
  previous_standing_score: number;
  techs_shared: string;
}

export interface PlayerTributesRow {
  payer_id: number;
  recipient_id: number;
  amount_per_turn: number;
  duration: number;
  turns_remaining: number;
  total_standing_delta: number;
  standing_turn_share: number;
  standing_applied_so_far: number;
  created_turn: number;
}

export interface BattleResultsRow {
  id: number;
  turn_number: number;
  owner_id: number;
  json_blob: string;
}

/**
 * Complete snapshot of all runtime game state at a given turn.
 * Serializable to JSON, importable back into the DB.
 */
export interface GameSnapshot {
  version: number;
  turn: number;
  players: PlayersRow[];
  stars: StarsRow[];
  planets: PlanetsRow[];
  ship_designs: ShipDesignsRow[];
  fleets: FleetsRow[];
  ships: ShipsRow[];
  explored_stars: ExploredStarsRow[];
  ship_build_queue: ShipBuildQueueRow[];
  player_techs: PlayerTechsRowPlain[];
  player_research_allocation: PlayerResearchAllocationRow[];
  player_treaties: PlayerTreatiesRow[];
  player_diplomatic_states: PlayerDiplomaticStatesRow[];
  player_tributes: PlayerTributesRow[];
  battle_results: BattleResultsRow[];
}

/**
 * A replay file is an array of snapshots, one per turn.
 * Turn 0 is the initial state right after galaxy generation.
 */
export type ReplayFile = GameSnapshot[];
