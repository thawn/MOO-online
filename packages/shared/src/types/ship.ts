import type { ShipsRow, ShipDesignsRow, ShipHullSizesRow, ShipComponentsRow, ShipBuildQueueRow } from './generated.js';

// ── Hull sizes ────────────────────────────────────────────────────────────────

export type HullSizeName = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gigantic';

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
export interface Ship extends Omit<ShipsRow, 'location_type' | 'is_retreating'> {
  location_type: LocationType;
  is_retreating: boolean;
  /** Denormalized design for display/logic */
  design?: ShipDesign;
}

/**
 * Public ship info shown to opponents who have detected this ship at 2× range
 * but not within full detection range. Includes location but not HP detail.
 * At full detection range, the full Ship object is shared.
 */
export interface ShipSpotted {
  id: number;
  owner_id: number;
  name: string;
  location_type: LocationType;
  location_id: number;
  dest_star_id: number | null;
  transit_progress: number;
  /** Design name only, no component details */
  design_name: string;
  hull_size: string;
}

// ── Combat ────────────────────────────────────────────────────────────────────

export interface CombatRound {
  attackerDamage: number;
  defenderDamage: number;
}

export interface CombatResult {
  attackerSurvivors: Ship[];
  defenderSurvivors: Ship[];
  rounds: CombatRound[];
  attackerRetreated: boolean;
  defenderRetreated: boolean;
}
