import type { StarsRow } from './generated.js';

/**
 * Star as used in game logic. `type` and `name` are narrowed to non-null
 * since they are always populated at runtime.
 */
export interface Star extends Omit<StarsRow, 'type' | 'name' | 'system_focus'> {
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
}
