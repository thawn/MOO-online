/**
 * CSS class names for planet size-based image sizing.
 * These values are applied to planet image elements to control their display size.
 */
export const PLANET_SIZE_CLASS: Record<string, string> = {
  tiny: 'planet-image-tiny',
  small: 'planet-image-small',
  medium: 'planet-image-medium',
  large: 'planet-image-large',
  huge: 'planet-image-huge',
};

/**
 * Get the CSS class for a planet size, with a fallback for unknown sizes.
 *
 * @param size - The planet size string (e.g., 'tiny', 'small', 'medium', 'large', 'huge')
 * @returns The corresponding CSS class name
 */
export function getPlanetSizeClass(size: string): string {
  return PLANET_SIZE_CLASS[size] ?? 'planet-image-medium';
}
