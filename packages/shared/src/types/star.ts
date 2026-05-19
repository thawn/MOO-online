import type { StarsRow } from './generated.js';

/**
 * Star as used in game logic. `type` and `name` are narrowed to non-null
 * since they are always populated at runtime.
 */
export interface Star extends Omit<StarsRow, 'type' | 'name'> {
  type: string;
  name: string;
  /** Normalized 0.0–1.0 */
  x: number;
  /** Normalized 0.0–1.0 */
  y: number;
}

/**
 * Star-type bonus modifiers that affect planet generation and gameplay.
 * Values are percentage bonuses (positive = bonus, negative = penalty).
 * Description is fetched from the star_types table.
 */
export interface StarTypeBonus {
  industry_bonus: number;
  pop_growth_bonus: number;
  research_bonus: number;
  description: string;
}
