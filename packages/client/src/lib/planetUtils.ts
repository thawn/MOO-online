/**
 * Shared UI utilities for planet display used by PlanetPanel and UnownedPlanetPanel.
 */
import type { PlanetSpecialBonus } from '@mooo/shared';

/**
 * Image size (in pixels) for each planet size tier.
 * Used to scale the planet image in the planet panel header.
 */
export const PLANET_SIZE_PX: Record<string, number> = {
  tiny:   36,
  small:  44,
  medium: 52,
  large:  60,
  huge:   68,
};

/**
 * Fallback planet image size (pixels) used when the size tier is unknown.
 * Corresponds to the 'medium' entry in {@link PLANET_SIZE_PX}.
 */
export const DEFAULT_PLANET_SIZE_PX = 52;

/**
 * Parse a comma-separated planet special string into a list of active special names.
 * Filters out empty strings and 'none'.
 *
 * @param special - Raw planet special column value (e.g. "rich,artifacts" or "none").
 * @returns Array of active special names.
 */
export function parsePlanetSpecials(special: string): string[] {
  return special
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== 'none');
}

/**
 * Build a lookup map from special name to its bonus definition.
 *
 * @param planetSpecials - Array of all planet special bonus definitions.
 * @returns Record keyed by special name.
 */
export function buildSpecialsMap(
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
): Record<string, PlanetSpecialBonus> {
  return Object.fromEntries(planetSpecials.map((s) => [s.special, s]));
}
