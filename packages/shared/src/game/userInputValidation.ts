import { SLIDER_KEYS } from './sliders.js';

const VALID_SLIDER_KEYS = new Set<string>(SLIDER_KEYS);

/**
 * Validate a numeric slider value: must be a finite number in [0, 100].
 * Returns an error message if invalid, or null if valid.
 */
export function validateSliderValue(col: string, value: unknown): string | null {
  if (typeof value !== 'number' || !isFinite(value)) {
    return `${col} must be a finite number`;
  }
  if (value < 0 || value > 100) {
    return `${col} must be between 0 and 100 (got ${value})`;
  }
  return null;
}

/**
 * Validate the value of the lockedSliders column.
 * Returns an error message if invalid, or null if valid.
 */
export function validateLockedSliders(value: unknown): string | null {
  if (typeof value !== 'string') return 'lockedSliders must be a string';
  if (value === '') return null;
  for (const token of value.split(',')) {
    const key = token.trim();
    if (!VALID_SLIDER_KEYS.has(key)) {
      return `lockedSliders contains invalid key: "${key}"`;
    }
  }
  return null;
}

