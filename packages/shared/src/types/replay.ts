import type {
  PlanetsRow,
  PlayersRow,
  StarsRow,
  ShipsRow,
  ShipDesignsRow,
  ShipBuildQueueRow,
  PlayerResearchAllocationRow,
} from './generated.js';

/**
 * Schema version for forward-compatible replay deserialization.
 */
export const REPLAY_VERSION = 1;

/** Raw DB row for explored_stars table */
export interface ExploredStarsRow {
  player_id: number;
  star_id: number;
}

/** Raw DB row for player_techs table */
export interface PlayerTechsRowPlain {
  player_id: number;
  tech_id: number;
}

/**
 * Complete snapshot of all runtime game state at a given turn.
 * Serializable to JSON, importable back into the DB.
 */
export interface GameSnapshot {
  version: number;
  turn: number;
  stars: StarsRow[];
  planets: PlanetsRow[];
  ships: ShipsRow[];
  players: PlayersRow[];
  ship_designs: ShipDesignsRow[];
  explored_stars: ExploredStarsRow[];
  ship_build_queue: ShipBuildQueueRow[];
  player_techs: PlayerTechsRowPlain[];
  player_research_allocation: PlayerResearchAllocationRow[];
}

/**
 * A replay file is an array of snapshots, one per turn.
 * Turn 0 is the initial state right after galaxy generation.
 */
export type ReplayFile = GameSnapshot[];
