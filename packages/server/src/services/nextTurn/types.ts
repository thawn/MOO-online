import type {
  Player,
  Planet,
  Ship,
  ShipComponent,
  ShipHullSize,
  ShipDesign,
  CompletedTechInfo,
  BattleResult,
  GroundBattleResult,
  Tech,
  Star as StarType,
} from '@mooo/shared';
import type { PlanetSpecialBonus } from '@mooo/shared';
import type { StarTypeConfig } from '@mooo/shared';

/** Data loaded once from game config, shared across all phases. */
export interface SharedConfig {
  planetSpecials: PlanetSpecialBonus[];
  planetEnvironments: Array<{ environment: string; population_factor: number }>;
  allTechs: Tech[];
  hullConfigs: ShipHullSize[];
  componentConfigs: ShipComponent[];
  starTypes: StarTypeConfig[];
  stars: StarType[];
  starsById: Map<number, StarType>;
  allDesigns: ShipDesign[];
  allDesignsById: Map<number, ShipDesign>;
}

/** Per-player tech data precomputed before phases. */
export interface PlayerTechData {
  techBonuses: Record<string, number>;
  techIds: number[];
  techNames: string[];
}

/** Context passed through all nextTurn phases. */
export interface NextTurnContext {
  currentPlayer: number;
  players: Player[];
  playersById: Map<number, Player>;
  sharedConfig: SharedConfig;
  playerTechData: Map<number, PlayerTechData>;
  popFactorMap: Record<string, number>;

  /** Tracks per-star PP consumed for emergency funding, keyed by player id then star id. */
  playerPpConsumedForCredits: Map<number, Map<number, number>>;

  /** Completed tech info for the current human player. */
  playerCompletedTechs: CompletedTechInfo[];

  /** All battle results collected during the turn. */
  allBattles: (BattleResult | GroundBattleResult)[];

  /** Battles enriched with DB row IDs for current player's response. */
  battlesWithRowId:
    (BattleResult & { dbRowId?: number })[] | (GroundBattleResult & { dbRowId?: number })[];

  /** Ships after movement phase (used for combat and battle visibility). */
  shipsAfterMovement: Ship[];

  /** All planets (re-fetched after combat/invasion modifications). */
  allPlanets: Planet[];
}

/** Result of the full nextTurn pipeline. */
export interface NextTurnResult {
  playerCompletedTechs: CompletedTechInfo[];
  battlesWithRowId: (BattleResult | GroundBattleResult)[];
}
