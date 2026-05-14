export interface Star {
  id: number;
  type: string;
  name: string;
  /** Normalized 0.0–1.0 */
  x: number;
  /** Normalized 0.0–1.0 */
  y: number;
}
