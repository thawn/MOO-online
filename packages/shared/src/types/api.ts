import type { PlanetWithStats } from './planet.js';
import type { Star } from './star.js';
import type { Player, PlayerPublic } from './player.js';
import type { PlanetSpecialBonus } from '../game/planetStats.js';
import type {
  PlanetEnvironmentConfig,
  PlanetSizeConfig,
  PlayerControlOption,
  StarTypeConfig,
} from './config.js';
import type {
  Ship,
  ShipSpotted,
  ShipDesign,
  ShipBuildQueueItem,
  ShipHullSize,
  ShipComponent,
  Fleet,
  BattleReport,
} from './ship.js';
import type { ResearchState } from './tech.js';

// ---- Request types ----

export interface NewGalaxyRequest {
  num_stars?: number;
  num_players?: number;
  currentPlayer: number;
  species_names?: string[];
  /** Optional per-player control options: human or AI difficulty (one per slot). */
  difficulties?: PlayerControlOption[];
  /** Galaxy age: 'young', 'average', or 'old'. Affects star type distribution. Default: 'average'. */
  galaxy_age?: string;
  /** Average number of planets per star system (Poisson mean). Default: 5. */
  avg_planets_per_star?: number;
  /** Optional scenario mode: 'combat_arena' or 'advanced_empire'. */
  mode?: string;
}

export interface GetPlayerGameDataRequest {
  currentPlayer: number;
}

export interface StoreUserInputRequest {
  currentPlayer: number;
  planets?: Record<string, Record<string, string | number>>;
  stars?: Record<string, Record<string, string | number | null>>;
  ships?: Record<string, Record<string, string | number | boolean>>;
  players?: Record<string, Record<string, string | number>>;
}

export interface NextTurnRequest {
  currentPlayer: number;
}

export interface TreatyAuthorization {
  target_star_id: number;
  opponent_ids?: number[];
  present_owner_ids?: number[];
  protected_owner_ids?: number[];
}

/** Structured 409 conflict returned when an armed action needs explicit target selection. */
export interface BattleTargetConflict {
  target_star_id: number;
  /** All opponent owners currently present at the target star system. */
  present_owner_ids: number[];
  /** Subset of present owners protected by a NAP+ treaty. */
  protected_owner_ids: number[];
}

export interface BuildShipRequest {
  currentPlayer: number;
  /** Star system where the ship will be built (queued on the first owned planet at this star). */
  star_id: number;
  design_id: number;
  /** Selected owners the deployed ship should engage; [] = engage nobody. */
  target_owner_ids?: number[];
  treaty_authorization?: TreatyAuthorization;
}

/** Add a repeat item to the build queue at a star system. */
export interface RepeatQueueItemRequest {
  currentPlayer: number;
  star_id: number;
  /** Selected owners the deployed ship should engage; [] = engage nobody. */
  target_owner_ids?: number[];
  treaty_authorization?: TreatyAuthorization;
}

export interface RepeatQueueItemResponse {
  message: string;
  queue_item_id: number;
}

export interface MoveShipRequest {
  currentPlayer: number;
  ship_id: number;
  /** Destination star id (required for inter-star FTL travel) */
  dest_star_id?: number;
  /** Destination planet id (for intra-star moves) */
  dest_planet_id?: number;
  /** Explicitly authorize hostile action against a NAG+ treaty partner. */
  ignore_treaty?: boolean;
  /** Move/redirect only this ship and remove it from its fleet. */
  detach_from_fleet?: boolean;
  /**
   * Explicit target owners to engage on arrival (null/omitted = legacy unrestricted).
   * Selected NAP+ owners have their treaties broken; unselected players are spared.
   */
  target_owner_ids?: number[];
}

export interface CreateShipDesignRequest {
  currentPlayer: number;
  name: string;
  hull_size: string;
  components: string[];
}

export interface ColonizeRequest {
  currentPlayer: number;
  /** ID of the colony ship to use (must have colony_base component). */
  ship_id: number;
  /** ID of the uncolonized planet to colonize. */
  planet_id: number;
}

export interface RemoveBuildQueueItemRequest {
  currentPlayer: number;
  /** ID of the queue item to remove. */
  queue_item_id: number;
}

export interface ReorderBuildQueueRequest {
  currentPlayer: number;
  /** Star system whose combined build queue is being reordered. */
  star_id: number;
  /** Ordered list of queue item IDs (new order, across all planets at this star). */
  ordered_ids: number[];
}

/** Enqueue trade goods production at a star system. Only one per star. */
export interface BuildTradeGoodsRequest {
  currentPlayer: number;
  /** Star system where trade goods will be enqueued. */
  star_id: number;
}

/** Buy a ship build queue item using credits. Server computes exact credits needed. */
export interface AllocateCreditsRequest {
  currentPlayer: number;
  /** Queue item ID to buy out. */
  queue_item_id: number;
}

export interface BuildTradeGoodsResponse {
  message: string;
  queue_item_id: number;
}

export interface AllocateCreditsResponse {
  message: string;
  credits_remaining: number;
}

export interface CancelShipTransitRequest {
  currentPlayer: number;
  ship_id: number;
}

export interface CancelDispatchedShipRequest {
  currentPlayer: number;
  ship_id: number;
}

export interface SetDeploymentTargetRequest {
  currentPlayer: number;
  star_id: number;
  target_star_id?: number | null;
  /** Selected owners ships deployed to this target should engage; omitted or [] = engage nobody. */
  target_owner_ids?: number[];
}

export interface MessageResponse {
  message: string;
}

export type SetDeploymentTargetResponse = MessageResponse;

export interface ChangeAllDeploymentTargetsRequest {
  currentPlayer: number;
  fromStarId: number;
  targetStarId: number;
  /** Selected owners ships deployed to this target should engage; omitted or [] = engage nobody. */
  target_owner_ids?: number[];
}

export type ChangeAllDeploymentTargetsResponse = MessageResponse;

export interface LandColonistsRequest {
  currentPlayer: number;
  /** ID of the planet to receive colonists. Must be owned by currentPlayer. */
  planet_id: number;
  /** IDs of the colony pod ships to unload (must all be at the planet's star, owned by currentPlayer). */
  ship_ids: number[];
}

export interface DeleteShipDesignRequest {
  currentPlayer: number;
  design_id: number;
}

export interface CombineShipsRequest {
  currentPlayer: number;
  ship_ids: number[];
}

export interface CombineShipsResponse {
  message: string;
  fleet_id: number;
}

export interface DisbandFleetRequest {
  currentPlayer: number;
  fleet_id: number;
}

export interface DisbandFleetResponse {
  message: string;
}

export interface RemoveFromFleetRequest {
  currentPlayer: number;
  ship_id: number;
}

export interface RemoveFromFleetResponse {
  message: string;
}

export interface FleetRenameRequest {
  currentPlayer: number;
  fleet_id: number;
  name: string;
}

export interface FleetRenameResponse {
  message: string;
}

export interface AssignToFleetRequest {
  currentPlayer: number;
  ship_ids: number[];
  fleet_id: number;
}

export interface AssignToFleetResponse {
  message: string;
  fleet_id: number;
}

export interface MergeFleetsRequest {
  currentPlayer: number;
  source_fleet_id: number;
  target_fleet_id: number;
}

export interface MergeFleetsResponse {
  message: string;
}

// ---- Response types ----

export interface StoreUserInputResponse {
  message: string;
  data?: number;
  details?: Record<string, number>;
}

export interface BuildShipResponse {
  message: string;
  queue_item_id: number;
}

export interface MoveShipResponse {
  message: string;
}

export interface CreateShipDesignResponse {
  message: string;
  design: ShipDesign;
}

export interface ColonizeResponse {
  message: string;
}

export interface RemoveBuildQueueItemResponse {
  message: string;
}

export interface ReorderBuildQueueResponse {
  message: string;
}

export interface CancelShipTransitResponse {
  message: string;
}

export interface CancelOrbitRequest {
  currentPlayer: number;
  ship_id: number;
}

export interface CancelOrbitResponse {
  message: string;
}

export interface CancelDispatchedShipResponse {
  message: string;
}

export interface CancelSendsRequest {
  currentPlayer: number;
  type: 'transit' | 'orbit';
  /** Required when type is 'transit'. */
  fleet_id?: number;
  /** Required when type is 'orbit'. */
  ship_ids?: number[];
}

export interface CancelSendsResponse {
  message: string;
  cancelled_count: number;
}

export interface LandColonistsResponse {
  message: string;
  /** Population added to the planet. */
  pop_added: number;
}

export interface DeleteShipDesignResponse {
  message: string;
  design_id: number;
}

// ---- Research types ----

export interface StoreResearchRequest {
  currentPlayer: number;
  /** Category to select tech level for, e.g. 'industry'. */
  category?: string;
  /** Tech level to research. Omit or null to deselect. */
  level?: number | null;
  /** Allocation percentages per category, must sum to 100. */
  allocation?: Record<string, number>;
  /** Research focus category — absorbs remainder. */
  research_focus?: string;
  /** Comma-separated locked category names. */
  locked_categories?: string;
}

export interface StoreResearchResponse {
  message: string;
  research?: ResearchState;
}

// ---- Blockade types ----

export interface ToggleBlockadeRequest {
  currentPlayer: number;
  /** The star system to blockade or unblockade. */
  star_id: number;
  /** True to activate blockade, false to deactivate. */
  active: boolean;
}

export interface ToggleBlockadeResponse {
  message: string;
  /** Number of ships whose is_blockading flag was updated. */
  ships_updated: number;
}

// ---- Defend Only types ----

export interface ToggleDefendOnlyRequest {
  currentPlayer: number;
  /** The star system to set defend only or clear. */
  star_id: number;
  /** True to activate defend only, false to deactivate. */
  active: boolean;
}

export interface ToggleDefendOnlyResponse {
  message: string;
  /** Number of rows updated in the star record. */
  star_updated: number;
}

export interface SetAttackTargetsRequest {
  currentPlayer: number;
  star_id: number;
  /** Opponent player IDs to engage; empty array = explicitly engage nobody. */
  opponent_ids: number[];
}

export interface SetAttackTargetsResponse {
  message: string;
  /** Number of ships updated with the attack order. */
  ships_updated: number;
}

// ---- Land troops (invasion) types ----

export interface LandTroopsRequest {
  currentPlayer: number;
  /** IDs of troop pod ships to move to orbit the target planet. */
  ship_ids: number[];
  /** ID of the enemy planet to invade. */
  dest_planet_id: number;
  /** Explicitly authorize invasion of a NAG+ treaty partner. */
  ignore_treaty?: boolean;
}

export interface LandTroopsResponse {
  message: string;
  /** IDs of ships that were successfully moved. */
  ship_ids: number[];
}

// ---- Transfer troops (load troops onto interstellar troop ship) types ----

export interface TransferTroopsRequest {
  currentPlayer: number;
  /** Empty or partially loaded interstellar troop ship to load troops onto. */
  target_ship_id: number;
  /** Loaded regular (non-FTL) in-system troop transports used to load troops. */
  donor_ship_ids: number[];
}

export interface TransferTroopsResponse {
  message: string;
  target_ship_id: number;
  /** Number of troops transferred into the target ship. */
  troops_loaded: number;
  /** Donor ships fully drained and consumed by the transfer. */
  consumed_donor_ids: number[];
}

export interface TransferAllTroopsRequest {
  currentPlayer: number;
  star_id: number;
}

export interface TransferAllTroopsResponse {
  message: string;
  troops_loaded: number;
  consumed_donor_ids: number[];
}

export interface CompletedTechInfo {
  /** Names of techs in the level that was completed. */
  names: string[];
  level: number;
  category: string;
  /** Whether the completion was unusually lucky (chance was < 5 %). */
  lucky: boolean;
}

export interface ApiResearchState extends ResearchState {
  /** Effective research generated per turn, including research tech multipliers and agreements. */
  researchPerTurn: number;
  /** Effective base research per turn before joint research bonuses. */
  baseResearchPerTurn?: number;
  /** Research per turn generated by joint research agreements. */
  jointResearchBonusPerTurn?: number;
  /** Joint research multiplier applied to each owned planet's research output. */
  jointResearchFactorsByPlanet?: Record<string, number>;
  /** Tech completions this turn — used for toast notifications. Cleared on next game state refresh. */
  completedTechs: CompletedTechInfo[];
}

/** Reason an AI broke a treaty with the current player. */
export type TreatyBreakReason = 'combat' | 'ally_combat' | 'standing_decay' | 'tribute_ended';

/** Event generated when another player (AI) breaks a treaty with the current player. */
export interface TreatyBreakEvent {
  /** Player ID of the treaty breaker. */
  breakerId: number;
  /** Name of the player who broke the treaty. */
  breakerName: string;
  /** Treaty type that was broken. */
  treatyType: TreatyType;
  /** Standing before the break penalty was applied. */
  standingBeforeBreak: number;
  /** Standing after the break penalty was applied. */
  standingAfterBreak: number;
  /** Why the AI broke the treaty. */
  reason: TreatyBreakReason;
}

export interface GameStateResponse {
  message: string;
  gameId: number;
  turn: number;
  gameOver: boolean;
  victoryType: 'conquest' | 'diplomacy' | null;
  winner: { id: number; name: string } | null;
  stars: Star[];
  planets: {
    owned: Record<string, PlanetWithStats>;
    explored: Record<string, PlanetWithStats>;
  };
  /** Current player's trade revenue per owned planet. */
  tradeIncomeByPlanet?: Record<string, number>;
  /** Current player's joint research bonus per owned planet. */
  jointResearchBonusByPlanet?: Record<string, number>;
  players: {
    player: Record<string, Player>;
    opponents: Record<string, PlayerPublic>;
  };
  ships: {
    /** Player's own ships — full detail */
    own: Ship[];
    /** Enemy ships within full detection range — full detail */
    detected: Ship[];
    /** Enemy ships within 2× detection range only — limited detail */
    spotted: ShipSpotted[];
  };
  /** Diplomatic state per opponent the player has made contact with (ship detected at a shared star). */
  diplomaticStates: DiplomaticState[];
  research: ApiResearchState;
  /** Combat results from this turn (space and ground) — cleared individually. */
  battles: BattleReport[];
  /** Treaty break events from this turn (AI broke treaties with current player). Cleared on next turn. */
  treatyBreakEvents: TreatyBreakEvent[];
  /** AI treaty offers awaiting a player decision. When non-empty, turn processing is paused. */
  pendingTreatyOffers?: PendingTreatyOffer[];
  /** Outcome of the most recent resolve_treaty_offer call (ephemeral). */
  treatyOfferResolution?: TreatyOfferResolution;
  config: {
    species: string[];
    /** Species name → FTL speed, used for ETA estimates on detected ships. */
    speciesFtlSpeeds: Record<string, number>;
    planetSpecials: PlanetSpecialBonus[];
    starTypes: StarTypeConfig[];
    shipDesigns: ShipDesign[];
    shipBuildQueues: Record<string, ShipBuildQueueItem[]>;
    hullSizes: ShipHullSize[];
    shipComponents: ShipComponent[];
    /** All ship components including tech-gated ones (used for ship design UI). */
    allShipComponents: ShipComponent[];
    /** Player's fleets — named groups of ships that move together. */
    fleets: Fleet[];
    /** Environment → population_factor mapping (used for terraforming projections). */
    planetEnvironments: PlanetEnvironmentConfig[];
    /** Size → population base mapping (used for terraforming max_pop recalc). */
    planetSizes: PlanetSizeConfig[];
    /** Tech-derived multiply bonuses (e.g. { waste: 0.75, waste_cost: 0.7 }). */
    techBonuses: Record<string, number>;
    galaxyScale: number;
  };
}

// ---- Scrap ship ----

export interface ScrapShipRequest {
  currentPlayer: number;
  ship_id: number;
}

export interface ScrapShipResponse {
  message: string;
  creditRefund: number;
}

// ---- Diplomacy types ----

/** Active tribute agreement between two players. */
export interface ActiveTribute {
  /** Player ID of the payer. */
  payerId: number;
  /** Player ID of the recipient. */
  recipientId: number;
  /** Credits transferred each turn. */
  amountPerTurn: number;
  /** Remaining turns in the agreement. */
  turnsRemaining: number;
}

/** Diplomatic war state derived from standing: war, alert, or peace. */
export type WarState = 'peace' | 'alert' | 'war';

/** Full diplomatic state between two players — replaces the flat string status. */
export interface DiplomaticState {
  /** Opponent player ID. */
  opponentId: number;
  /** Numeric diplomatic standing (-100 to 100). */
  standing: number;
  /** Derived state label. */
  state: WarState;
  /** Tech IDs already shared between this pair. */
  techsShared: number[];
  /** Tech IDs the opponent currently owns. */
  opponentTechIds: number[];
  /** Active tribute involving this pair, from current player's perspective. */
  activeTribute?: ActiveTribute;
  /** Active treaty with this opponent (if any). */
  treaty?: TreatyType;
  /** Whether a trade agreement is active independently of the primary treaty. */
  tradeActive?: boolean;
  /** Current player's trade revenue per turn from this opponent. */
  ownTradeIncome?: number;
  /** Opponent's trade revenue per turn from this player. */
  partnerTradeIncome?: number;
  /** Whether a joint research agreement is active independently of the primary treaty. */
  jointResearchActive?: boolean;
  /** Current player's bonus research per turn from this opponent. */
  ownJointResearchBonus?: number;
  /** Opponent's bonus research per turn from this player. */
  partnerJointResearchBonus?: number;
  /** Turn number of last treaty proposal (for cooldown tracking). */
  lastProposalTurn?: number;
}

export interface OfferTributeRequest {
  currentPlayer: number;
  opponentId: number;
  /** Credits per turn to pay. */
  amountPerTurn: number;
  /** Number of turns the tribute lasts (1-10). */
  duration: number;
}

export interface OfferTributeResponse {
  message: string;
  /** Standing delta applied immediately (30% of total). */
  immediateStandingDelta: number;
  /** Standing delta applied per turn (70% of total spread over duration). */
  perTurnStandingDelta: number;
  /** Credits transferred each turn. */
  perTurnCredits: number;
  /** Duration in turns. */
  duration: number;
}

export interface BreakTributeRequest {
  currentPlayer: number;
  opponentId: number;
}

export interface BreakTributeResponse {
  message: string;
  /** Standing penalty applied (negative). */
  penalty: number;
}

export interface SendGiftRequest {
  currentPlayer: number;
  opponentId: number;
  /** Credits, technologies, and/or planets transferred without a treaty. */
  sweeteners: TreatySweeteners;
}

export interface SendGiftResponse {
  message: string;
  standingDelta: number;
}

export interface TradeTechRequest {
  currentPlayer: number;
  opponentId: number;
  /** Tech ID the player wants from the opponent. */
  techIdWanted: number;
  /** Tech ID the player offers in exchange. */
  techIdOffered: number;
  /** Optional credit sweetener (>= 0, <= askedTechCost / 2). */
  creditAmount?: number;
}

export interface TradeTechResponse {
  message: string;
  /** Whether the opponent accepted the trade. */
  accepted: boolean;
  /** Tech the player asked for. */
  techRequested: string;
  /** Tech the player offered. */
  techOffered: string;
  /** Standing delta applied to initiator (positive or negative). */
  standingDelta: number;
  /** Standing delta applied to opponent (always non-negative). */
  opponentStandingDelta: number;
  /** Credits spent on sweetener. */
  creditsSpent: number;
  /** If rejected, minimum credits needed to make the trade acceptable. */
  minCreditsNeeded?: number;
}

// ---- Treaty types ----

/** Treaty types in hierarchical order (low to high). */
export type TreatyType =
  | 'war'
  | 'ceasefire'
  | 'peace'
  | 'trade'
  | 'joint_research'
  | 'non_aggression'
  | 'mutual_defense'
  | 'alliance';

export interface OfferTreatyRequest {
  currentPlayer: number;
  opponentId: number;
  treatyType: TreatyType;
  /** Compensation offered by the player to the AI. */
  sweeteners?: TreatySweeteners;
}

export interface OfferTreatyResponse {
  message: string;
  accepted: boolean;
  treatyType: TreatyType;
  standingDelta: number;
  /** AI counter-offer when a non-war player offer is rejected. */
  counterOffer?: TreatyCounterOffer;
  /** Best acceptance chance with all available assets when no counter is achievable. */
  maxAcceptanceChance?: number;
}

/** AI counter-offer to a player-initiated treaty proposal. */
export interface TreatyCounterOffer {
  /** Treaty type the AI is willing to accept (may differ from the requested tier). */
  treatyType: TreatyType;
  /** Treaty type the player originally requested. */
  requestedTreatyType: TreatyType;
  /** Total player compensation required for the counter treaty. */
  sweeteners: TreatySweeteners;
  /** Additional compensation required beyond the player's original offer. */
  additionalSweeteners: TreatySweeteners;
  /** Total standing value of `sweeteners`. */
  value: number;
  /** Standing value of `additionalSweeteners`. */
  additionalValue: number;
  /** Acceptance chance the counter is sized for (e.g. 0.95). */
  targetAcceptanceChance: number;
  /** True when accepting this counter applies the treaty deterministically. */
  guaranteed: boolean;
}

export interface AcceptTreatyCounterOfferRequest {
  currentPlayer: number;
  opponentId: number;
  treatyType: TreatyType;
  sweeteners: TreatySweeteners;
}

export interface TreatyNegotiationContextRequest {
  currentPlayer: number;
  opponentId: number;
}

export interface TreatyNegotiationContext {
  /** Assets the player can transfer to this opponent, with standing values. */
  playerAssets: ProposerAssets;
  /** Initiating player's treaty threshold factor (matches offer acceptance). */
  thresholdFactor: number;
}

export interface BreakTreatyRequest {
  currentPlayer: number;
  opponentId: number;
  /** Agreement/treaty to break (diplomatic treaty or independent agreement). */
  treatyType: TreatyType;
}

export interface BreakTreatyResponse {
  message: string;
  penalty: number;
}

/** Assets the AI attaches to a treaty proposal as compensation. */
export interface TreatySweeteners {
  credits: number;
  techIds: number[];
  planetIds: number[];
}

/** Transferable technology offered by the proposer, with its standing value. */
export interface SweetenerTechOption {
  id: number;
  name: string;
  cost: number;
  standingValue: number;
}

/** Transferable planet offered by the proposer, with its standing value. */
export interface SweetenerPlanetOption {
  id: number;
  name: string;
  population: number;
  standingValue: number;
}

/** Assets the proposer can offer in a counter-offer negotiation. */
export interface ProposerAssets {
  credits: number;
  techs: SweetenerTechOption[];
  planets: SweetenerPlanetOption[];
  /** Recipient's credit income per turn, used to value credit demands in the UI. */
  recipientIncome: number;
}

/** AI treaty offer awaiting a decision from the human player. */
export interface PendingTreatyOffer {
  id: number;
  proposerId: number;
  proposerName: string;
  treatyType: TreatyType;
  /** War declarations are informational and cannot be declined or countered. */
  informational: boolean;
  /** True when accepting would block combat and cancel attack orders against the proposer. */
  cancelsAttacks: boolean;
  /** Number of player attack orders (ship and deployment) that would be cancelled. */
  attackOrdersToCancel: number;
  /** Compensation included in this offer. */
  sweeteners: TreatySweeteners;
  /** Total standing value of the included compensation. */
  sweetenerValue: number;
  /** Recipient's current standing toward the proposer. */
  recipientStanding: number;
  /** Proposer's current standing toward the recipient. */
  proposerStanding: number;
  /** Standing gap to bridge with compensation (including peace recovery). */
  standingGap: number;
  /** Initiating proposer's Sociology treaty threshold factor. */
  proposerThresholdFactor?: number;
  /** Assets the proposer can still offer in a counter-offer. */
  proposerAssets: ProposerAssets;
  /** Assets the recipient/player can offer in a counter-offer. */
  playerAssets: ProposerAssets;
  /** True after the player has already used their one counter-offer. */
  counterAttempted: boolean;
  /** Whether the player may send a counter-offer for this offer. */
  canCounter: boolean;
  /** Treaty types the player may counter with, given the current treaty state. */
  counterTreatyOptions: TreatyType[];
}

export interface CounterTreatyOffer {
  treatyType: TreatyType;
  /** Compensation requested from the AI by the player. */
  sweeteners: TreatySweeteners;
  /** Compensation offered by the player to the AI. */
  playerSweeteners: TreatySweeteners;
}

export type ResolveTreatyOfferRequest =
  | {
      currentPlayer: number;
      offerId: number;
      action: 'accept' | 'decline' | 'acknowledge';
    }
  | {
      currentPlayer: number;
      offerId: number;
      action: 'counter';
      counter: CounterTreatyOffer;
    };

export interface TreatyOfferResolution {
  offerId: number;
  outcome: 'accepted' | 'declined' | 'acknowledged' | 'counter_accepted' | 'counter_rejected';
  message: string;
}
