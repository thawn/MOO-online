import { PLANET_SIZE_ORDER } from './generatedConstants.js';

export function calculateMaxPop(sizePopulation: number, environmentFactor: number): number {
  return Math.max(0.1, Math.round(sizePopulation * environmentFactor * 10) / 10);
}

/**
 * CSS class names for planet size-based image sizing, derived from schema
 * planet_sizes insertion order.
 */
export const PLANET_SIZE_CLASS: Record<string, string> = Object.fromEntries(
  PLANET_SIZE_ORDER.map((size) => [size, `planet-image-${size}`])
);

/**
 * Get the CSS class for a planet size, with a fallback for unknown sizes.
 *
 * @param size - The planet size string (e.g., 'tiny', 'small', 'medium', 'large', 'huge')
 * @returns The corresponding CSS class name
 */
export function getPlanetSizeClass(size: string): string {
  return PLANET_SIZE_CLASS[size] ?? 'planet-image-medium';
}
