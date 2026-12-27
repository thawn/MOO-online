import type { StarsRow } from './generated.js';

/**
 * Star as used in game logic. `type` and `name` are narrowed to non-null
 * since they are always populated at runtime.
 */
export interface Star extends Omit<
  StarsRow,
  | 'type'
  | 'name'
  | 'system_focus'
  | 'governor'
  | 'governor_defense_target'
  | 'defend_only_owners'
  | 'deployment_attack_targets'
  | 'pd_attack_targets'
> {
  governor?: string;
  governor_defense_target?: number;
  /**
   * Per-system attack order for auto-deployed ships (same encoding as ships.attack_targets):
   * '' = engage nobody (default), CSV of player IDs = only those owners, null = legacy
   * unconfigured order (treated as engage nobody on deployment).
   */
  deployment_attack_targets?: string | null;
  type: string;
  name: string;
  /** Normalized 0.0–1.0 */
  x: number;
  /** Normalized 0.0–1.0 */
  y: number;
  /**
   * Per-system auto-switch focus target. When set, overrides `empire_focus` for planets
   * in this star system. `null` means fall back to the player's empire focus.
   */
  system_focus?: string | null;
  /**
   * Comma-separated list of player IDs whose ships in this star system should defend only
   * and not initiate combat against the star's owner.
   */
  defend_only_owners: string;
  /**
   * JSON map of player ID to target player IDs for one-turn planetary defense
   * attack orders. Missing entry means planetary defense is defend-only.
   */
  pd_attack_targets?: string | null;
}
