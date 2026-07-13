import type { Star, PlanetWithStats, PlanetStats, Player, PlayerPublic } from '@mooo/shared';
import type { Ship, ShipSpotted, ShipDesign, ShipBuildQueueItem, ShipHullSize, ShipComponent } from '@mooo/shared';
import type { ApiResearchState, PlanetSpecialBonus, StarTypeConfig, BattleResult } from '@mooo/shared';
import type { DiplomaticState } from '@mooo/shared';

export type { BattleResult, DiplomaticState };

/** @deprecated Use DiplomaticState from @mooo/shared instead. */
export type WarState = DiplomaticState;

export interface AiGameState {
  turn: number;
  player: Player;
  opponents: Record<string, PlayerPublic>;
  stars: Star[];
  planets: Record<string, PlanetWithStats>;
  exploredPlanets: Record<string, PlanetWithStats>;
  ships: Ship[];
  detectedEnemyShips: Ship[];
  spottedEnemyShips: ShipSpotted[];
  research: ApiResearchState;
  shipDesigns: ShipDesign[];
  shipBuildQueues: Record<string, ShipBuildQueueItem[]>;
  hullSizes: ShipHullSize[];
  shipComponents: ShipComponent[];
  planetSpecials: PlanetSpecialBonus[];
  starTypes: StarTypeConfig[];
  warState: WarState;
  battleResults: BattleResult[];
  lastTurnPlanetsLost: number;
}

// ---- Action types ----

export type AiAction =
  | SetPlanetSlidersAction
  | SetEmpireFocusAction
  | SetResearchAction
  | CreateShipDesignAction
  | BuildShipAction
  | MoveShipAction
  | ColonizeAction
  | LandColonistsAction;

export interface SetPlanetSlidersAction {
  type: 'setPlanetSliders';
  planetId: number;
  shipResources: number;
  defenseResources: number;
  industryResources: number;
  ecoResources: number;
  researchResources: number;
  focus?: string;
}

export interface SetEmpireFocusAction {
  type: 'setEmpireFocus';
  empireFocus: string;
}

export interface SetResearchAction {
  type: 'setResearch';
  category?: string;
  /** Tech level to research (or null to deselect). Previously techId, now represents the target level. */
  techId: number | null;
  allocation?: Record<string, number>;
  researchFocus?: string;
}

export interface CreateShipDesignAction {
  type: 'createShipDesign';
  name: string;
  hullSize: string;
  components: string[];
}

export interface BuildShipAction {
  type: 'buildShip';
  starId: number;
  designId: number;
}

export interface MoveShipAction {
  type: 'moveShip';
  shipId: number;
  destStarId?: number;
  destPlanetId?: number;
}

export interface ColonizeAction {
  type: 'colonize';
  shipId: number;
  planetId: number;
}

export interface LandColonistsAction {
  type: 'landColonists';
  planetId: number;
  shipIds: number[];
}
