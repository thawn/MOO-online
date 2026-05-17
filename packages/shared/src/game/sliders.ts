/**
 * Validate that the five resource sliders sum to exactly 100 (within floating-point tolerance).
 * Throws if they do not.
 */
export function ensureSliderSum(planet: {
  shipResources: number;
  defenseResources: number;
  industryResources: number;
  ecoResources: number;
  researchResources: number;
}): void {
  const sum =
    planet.shipResources +
    planet.defenseResources +
    planet.industryResources +
    planet.ecoResources +
    planet.researchResources;

  if (Math.abs(sum - 100) > 0.01) {
    throw new Error(
      `The total sum of all resource allocation sliders must be 100 (got ${sum}).`,
    );
  }
}

export type SliderKey =
  | 'shipResources'
  | 'defenseResources'
  | 'industryResources'
  | 'ecoResources'
  | 'researchResources';

export type Sliders = Record<SliderKey, number>;

export const SLIDER_KEYS: SliderKey[] = [
  'shipResources',
  'defenseResources',
  'industryResources',
  'ecoResources',
  'researchResources',
];

/** Parse a comma-separated lockedSliders string into a Set of valid SliderKeys. */
export function parseLockedSliders(raw: string): Set<SliderKey> {
  if (!raw) return new Set();
  const validKeys = new Set<string>(SLIDER_KEYS);
  const result = new Set<SliderKey>();
  for (const token of raw.split(',')) {
    const key = token.trim();
    if (validKeys.has(key)) result.add(key as SliderKey);
  }
  return result;
}

/** Serialize a Set of SliderKeys to a comma-separated string for storage. */
export function serializeLockedSliders(locked: ReadonlySet<SliderKey>): string {
  return [...locked].join(',');
}

/**
 * Transfer the old focus slider's value to the new focus slider, setting the
 * old focus to 0. All other sliders are untouched. No-op when old === new.
 */
export function transferFocus(
  sliders: Sliders,
  oldFocus: SliderKey,
  newFocus: SliderKey,
): Sliders {
  if (oldFocus === newFocus) return sliders;
  return {
    ...sliders,
    [newFocus]: sliders[newFocus] + sliders[oldFocus],
    [oldFocus]: 0,
  };
}

/**
 * Apply a user-initiated slider change
 *
 * - changedKey !== focusKey: the focus slider absorbs the entire difference;
 *   all other sliders (including locked ones) are untouched.
 * - changedKey === focusKey: the delta is distributed equally among unlocked,
 *   non-focus sliders. Locked sliders are frozen. If any slider would go below
 *   0 it is clamped to 0 and the deficit is returned to focus.
 *
 * Slider values are floating-point; no rounding is applied.
 */
export function applySliderChange(
  sliders: Sliders,
  changedKey: SliderKey,
  newValue: number,
  focusKey: SliderKey,
  lockedKeys: ReadonlySet<SliderKey> = new Set(),
): Sliders {
  const result = { ...sliders };

  if (changedKey !== focusKey) {
    // Focus slider absorbs the change; all others stay fixed.
    const fixedSum = SLIDER_KEYS
      .filter((k) => k !== changedKey && k !== focusKey)
      .reduce((acc, k) => acc + result[k], 0);

    const clamped = Math.min(Math.max(0, newValue), 100 - fixedSum);
    result[changedKey] = clamped;
    result[focusKey] = 100 - clamped - fixedSum;
    return result;
  }

  // Focus slider moved — apply equal delta to unlocked others, clamping to 0.
  // Any deficit from clamping is returned to focus.
  const others = SLIDER_KEYS.filter((k) => k !== focusKey && !lockedKeys.has(k));
  const lockedSum = SLIDER_KEYS
    .filter((k) => k !== focusKey && lockedKeys.has(k))
    .reduce((acc, k) => acc + result[k], 0);
  const maxFocus = 100 - lockedSum;
  const clamped = Math.min(Math.max(0, newValue), maxFocus);
  result[focusKey] = clamped;
  const remainder = maxFocus - clamped;
  const currentOthersSum = others.reduce((acc, k) => acc + result[k], 0);
  const diff = remainder - currentOthersSum;
  const delta = others.length > 0 ? diff / others.length : 0;

  let deficit = 0;
  for (const k of others) {
    result[k] += delta;
    if (result[k] < 0) {
      deficit -= result[k];
      result[k] = 0;
    }
  }
  result[focusKey] -= deficit;

  return result;
}
