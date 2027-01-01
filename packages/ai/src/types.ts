import type { Star, PlanetWithStats, Player, TreatyType, WarState } from '@mooo/shared';
import type {
  Ship,
  ShipSpotted,
  ShipDesign,
  ShipBuildQueueItem,
  ShipHullSize,
  ShipComponent,
} from '@mooo/shared';
import type {
  ApiResearchState,
  PlanetSpecialBonus,
  BattleReport,
  PlanetEnvironmentConfig,
  PlanetSizeConfig,
  StarTypeConfig,
} from '@mooo/shared';

export interface AiOpponent extends Player {
  techBonuses?: Record<string, number>;
}

export interface AiGameState {
  turn: number;
  player: Player;
  /** The AI player's own multiply tech bonuses (applied once to derived stats). */
  techBonuses?: Record<string, number>;
  opponents: Record<string, AiOpponent>;
  stars: Star[];
  planets: Record<string, PlanetWithStats>;
  exploredPlanets: Record<string, PlanetWithStats>;
  exploredStarIds: number[];
  ships: Ship[];
  detectedEnemyShips: Ship[];
  spottedEnemyShips: ShipSpotted[];
  research: ApiResearchState;
  shipDesigns: ShipDesign[];
  shipBuildQueues: Record<string, ShipBuildQueueItem[]>;
  hullSizes: ShipHullSize[];
  shipComponents: ShipComponent[];
  planetEnvironments?: PlanetEnvironmentConfig[];
  planetSizes?: PlanetSizeConfig[];
  planetSpecials: PlanetSpecialBonus[];
  starTypes: StarTypeConfig[];
  warState: WarState;
  battleResults: BattleReport[];
  lastTurnPlanetsLost: number;
  diplomaticStates: AiDiplomaticState[];
  /** Own GDP-based credit income per turn (same basis as combat standing losses). */
  creditIncomePerTurn?: number;
  /** Current trade income received from each partner, keyed by player id. */
  tradeIncomeByOpponent?: Record<string, number>;
  /** Static default ship designs (used to value default troop transports). */
  defaultShipDesigns?: Array<{ name: string; hull_size: string; components: string[] }>;
  /** All ship design names across the galaxy, used for galaxy-wide unique AI design names. */
  galaxyShipDesignNames?: string[];
  /** Researched tech names per player, used to estimate planetary-defense stats. */
  techNamesByPlayer?: Record<string, string[]>;
  /** Persisted AI attack campaigns (active, pending, completed, abandoned). */
  attackCampaigns?: AiAttackCampaignState[];
}

export type AttackCampaignStatus = 'pending' | 'active' | 'completed' | 'abandoned';

export interface AttackCampaignTarget {
  planetId: number;
  starId: number;
  origin: 'initial' | 'expansion';
  addedTurn: number;
}

export interface AiAttackCampaignState {
  opponentId: number;
  targetPlanets: AttackCampaignTarget[];
  status: AttackCampaignStatus;
  capturedInitialTargets: number;
  unwinnableTurns: number;
  createdTurn: number;
  updatedTurn: number;
  abandonedTurn: number;
  abandonReason: string;
}

export type AiDiplomaticPosture = 'neutral' | 'friendly' | 'hostile' | 'war' | 'seeking_peace';

export interface AiDiplomaticState {
  opponentId: number;
  standing: number;
  previousStanding?: number;
  treaty?: TreatyType;
  tradeActive?: boolean;
  jointResearchActive?: boolean;
  lastProposalTurn?: number;
  /** True while an accepted AI-offered treaty's goodwill lock is active. */
  treatyLocked?: boolean;
  /** Total standing value of assets the AI can offer this opponent. */
  sweetenerCapacity?: number;
  /** True when this opponent has attack orders targeting the AI. */
  underAttack?: boolean;
  /** Persistent AI posture toward this opponent. Omitted in legacy test states. */
  posture?: AiDiplomaticPosture;
  pendingPosture?: AiDiplomaticPosture;
  pendingPostureTurns?: number;
  postureChangedTurn?: number;
  /** Turn when the current treaty was created (for war commitment/grace). */
  treatyCreatedTurn?: number;
}

// ---- Action types ----

export type AiAction =
  | SetPlanetSlidersAction
  | SetEmpireFocusAction
  | SetResearchAction
  | CreateShipDesignAction
  | BuildShipAction
  | AllocateCreditsAction
  | MoveShipAction
  | ColonizeAction
  | LandColonistsAction
  | OfferTreatyAction
  | BreakTreatyAction
  | TransferTroopsAction;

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
  /** When true, immediately pay credits to complete the queued ship this turn. */
  buyWithCredits?: boolean;
}

export interface AllocateCreditsAction {
  type: 'allocateCredits';
  queueItemId: number;
}

export interface MoveShipAction {
  type: 'moveShip';
  shipId: number;
  destStarId?: number;
  destPlanetId?: number;
  /** Move/redirect only this ship and remove it from its fleet. */
  detachFromFleet?: boolean;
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

export interface OfferTreatyAction {
  type: 'offerTreaty';
  opponentId: number;
  treatyType: TreatyType;
  /** Initial campaign targets attached to an offensive war declaration. */
  attackTargets?: AttackCampaignTarget[];
}

export interface BreakTreatyAction {
  type: 'breakTreaty';
  opponentId: number;
  treatyType: TreatyType;
}

export interface TransferTroopsAction {
  type: 'transferTroops';
  targetShipId: number;
  donorShipIds: number[];
}
