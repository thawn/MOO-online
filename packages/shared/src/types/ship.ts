import type {
  ShipsRow,
  ShipDesignsRow,
  ShipHullSizesRow,
  ShipComponentsRow,
  ShipBuildQueueRow,
  FleetsRow,
} from './generated.js';
import type { HULL_ORDER } from '../config/generatedConstants.js';

// ── Hull sizes ────────────────────────────────────────────────────────────────

export type HullSizeName = (typeof HULL_ORDER)[number];

export interface ShipHullSize extends ShipHullSizesRow {
  name: HullSizeName;
}

// ── Components ────────────────────────────────────────────────────────────────

/** Parsed effects object stored as JSON in ship_components.effects */
export interface ComponentEffects {
  ftl?: boolean;
  colonize?: boolean;
  /** Pop units deposited on colonization */
  pop?: number;
  /** Factory units deposited on colonization */
  factories?: number;
  /** Pop units transported (colony pod) */
  transport_pop?: number;
  /** Attack power added per component */
  attack?: number;
  /** HP bonus added per component */
  hp_bonus?: number;
  /** Flat per-shot damage reduction; only one shield component per ship */
  shield?: number;
  /** Troops carried per component (troop pod) */
  troops?: number;
}

export interface ShipComponent extends Omit<ShipComponentsRow, 'effects'> {
  effects: ComponentEffects;
}

// ── Designs ───────────────────────────────────────────────────────────────────

/** Parsed ship design (components array parsed from JSON string) */
export interface ShipDesign extends Omit<ShipDesignsRow, 'components'> {
  /** Ordered list of component names, e.g. ["ftl_drive", "weapon_laser"] */
  components: string[];
}

// ── Build queue ───────────────────────────────────────────────────────────────

export interface ShipBuildQueueItem extends ShipBuildQueueRow {
  /** Denormalized design for display purposes */
  design?: ShipDesign;
  /** Total production cost for the design */
  total_cost?: number;
}

// ── Ships ─────────────────────────────────────────────────────────────────────

export type LocationType = 'star' | 'planet' | 'transit';

/** A ship in the game world */
export interface Ship extends Omit<
  ShipsRow,
  | 'location_type'
  | 'is_retreating'
  | 'is_stand_down'
  | 'is_blockading'
  | 'troops'
  | 'attack_targets'
> {
  location_type: LocationType;
  /** Troops currently carried. 0 = empty. null/undefined = full design capacity. */
  troops?: number | null;
  /**
   * Explicit attack order for the current turn (restored from DB as CSV).
   * null/undefined = unrestricted, '' = explicitly engage nobody,
   * CSV of player IDs = only engage those owners.
   */
  attack_targets?: string | null;
  is_retreating: boolean;
  /** True when the ship should not initiate combat (defensive only). Derived at runtime from the star-level defend_only_owners setting. */
  is_stand_down: boolean;
  /** True when the ship's owner has ordered it to blockade this star system. */
  is_blockading: boolean;
  /** Denormalized design for display/logic */
  design?: ShipDesign;
  /** Star position for rendering (set by server for planet-located ships) */
  star_id?: number | null;
  /** Runtime status: ship is currently slowed by an active warp field disruptor. */
  warp_disrupted?: boolean;
  /** Runtime status: deep warp bubble is negating a hostile disruptor field the ship is passing through. */
  deep_warp_bubble_active?: boolean;
  /** Runtime status: redirect is blocked because a deep warp bubble ship is under disruptor effect. */
  warp_redirect_blocked?: boolean;
}

/**
 * Public ship info shown to opponents who have detected this ship at 2× range
 * but not within full detection range. Includes location but not HP detail.
 * For in-transit ships, destination coordinates (not star id) are included
 * so the ship can be rendered at its interpolated position without revealing
 * which star the ship is heading toward.
 * At full detection range, the full Ship object is shared.
 */
export interface ShipSpotted {
  id: number;
  owner_id: number;
  name: string;
  location_type: LocationType;
  location_id: number;
  /** Star id for rendering planet-located ships. */
  star_id?: number | null;
  /** Destination star x (0-1), only set when in transit. */
  transit_dest_x: number | null;
  /** Destination star y (0-1), only set when in transit. */
  transit_dest_y: number | null;
  /** Progress 0-1 along the transit route. */
  transit_progress: number;
  /** Design name only, no component details */
  design_name: string;
  hull_size: string;
  /** Runtime status: ship is currently slowed by an active warp field disruptor. */
  warp_disrupted?: boolean;
  /** Runtime status: deep warp bubble is negating a hostile disruptor field. */
  deep_warp_bubble_active?: boolean;
}

// ── Combat ────────────────────────────────────────────────────────────────────

export interface CombatRound {
  attackerDamage: number;
  defenderDamage: number;
  attackerDamageAbsorbed?: number;
  defenderDamageAbsorbed?: number;
}

export interface CombatResult {
  attackerSurvivors: Ship[];
  defenderSurvivors: Ship[];
  rounds: CombatRound[];
  attackerRetreated: boolean;
  defenderRetreated: boolean;
}

/** Per-round breakdown for battle log display. */
export interface BattleRoundLog {
  round: number;
  attackerDamageDealt: number;
  defenderDamageDealt: number;
  /** Damage from attacker shots absorbed by defender shields (actual and overkill excluded). */
  attackerDamageAbsorbed?: number;
  /** Damage from defender shots absorbed by attacker shields. */
  defenderDamageAbsorbed?: number;
  attackerShipsDestroyed: { shipId: number; shipName: string }[];
  defenderShipsDestroyed: { shipId: number; shipName: string }[];
}

/** Full combat result entry shown to the user after a turn. */
export interface BattleResult extends DbRowIdExtension {
  /** Star ID where the battle occurred (null for interception in transit). */
  star_id: number | null;
  /** Star name for display. */
  starName: string;
  attackerOwnerId: number;
  defenderOwnerId: number;
  rounds: BattleRoundLog[];
  attackerSurvivors: { shipId: number; shipName: string; hp: number; maxHp: number }[];
  defenderSurvivors: { shipId: number; shipName: string; hp: number; maxHp: number }[];
  attackerRetreated: boolean;
  defenderRetreated: boolean;
  winnerOwnerId: number | null;
  /** Which player initiated the interception (null if regular end-of-turn combat). */
  interceptingPlayerId: number | null;
  /** True when one side is clearly the aggressor (stand-down defense, interception, invasion). False for mutual combat where both sides are aggressive. */
  isClearAttack: boolean;
  /**
   * Ships that surrendered to the winning armed fleet.
   * These ships switch ownership (newOwnerId) rather than being destroyed.
   */
  surrenderedShips?: {
    shipId: number;
    shipName: string;
    previousOwnerId: number;
    newOwnerId: number;
    ppCost: number;
  }[];
  /**
   * Unarmed ships that were destroyed during a surrender encounter
   * (those that failed to surrender and were eliminated).
   */
  destroyedUnarmedShips?: { shipId: number; shipName: string }[];
}

/** Request body for the intercept API endpoint. */
export interface InterceptRequest {
  currentPlayer: number;
  ship_id: number;
  target_ship_id: number;
  /** Explicitly authorize interception of a NAG+ treaty partner. */
  ignore_treaty?: boolean;
}

/** Response from the intercept API endpoint. */
export interface InterceptResponse {
  message: string;
  battle?: BattleResult;
}

// ── Fleets ────────────────────────────────────────────────────────────────────

/** Named group of ships that move together. */
export interface Fleet extends FleetsRow {}

// ── Ground combat battle report ────────────────────────────────────────────────

/** Per-round breakdown for ground battle log display. */
export interface GroundBattleRoundLog {
  round: number;
  attackerDamageDealt: number;
  defenderDamageDealt: number;
}

/** DB row ID for client-side one-by-one clearing. Only set by server. */
type DbRowIdExtension = {
  dbRowId?: number;
  /** Client-side read tracking. Not persisted. */
  read?: boolean;
  /** Battle observed via detection (not directly participated in). */
  observed?: boolean;
  /** Partially observed (spotting range only) — show summary but not detail. */
  partialObservation?: boolean;
};

/** Full ground combat result entry shown to the user after a turn. */
export interface GroundBattleResult extends DbRowIdExtension {
  battleType: 'ground';
  planetId: number;
  planetName: string;
  starName: string;
  attackerOwnerId: number;
  defenderOwnerId: number;
  attackerTroopsSent: number;
  defenderTroopsInitial: number;
  planetDefense: number;
  attackerSurvivors: number;
  defenderSurvivors: number;
  attackerWon: boolean;
  rounds: GroundBattleRoundLog[];
  planetPopulation: number;
  planetMaxPopulation?: number;
  /** Planet specials string at the time of the battle. */
  planetSpecial?: string;
}

/** Union of space and ground battle results. */
export type BattleReport = BattleResult | GroundBattleResult;
