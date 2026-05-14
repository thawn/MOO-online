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

type Sliders = {
  shipResources: number;
  defenseResources: number;
  industryResources: number;
  ecoResources: number;
  researchResources: number;
};

const SLIDER_KEYS: (keyof Sliders)[] = [
  'shipResources',
  'defenseResources',
  'industryResources',
  'ecoResources',
  'researchResources',
];

/**
 * Apply a user-initiated slider change, keeping the sum exactly 100.
 *
 * - changedKey !== focusKey: the focus slider absorbs the entire difference;
 *   all other sliders are untouched.
 * - changedKey === focusKey: the delta (remainder - currentOthersSum) is
 *   distributed equally among the other sliders. If any slider would go below
 *   0 it is clamped to 0 and the deficit is returned to focus.
 *
 * Slider values are floating-point; no rounding is applied.
 */
export function applySliderChange(
  sliders: Sliders,
  changedKey: keyof Sliders,
  newValue: number,
  focusKey: keyof Sliders,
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

  // Focus slider moved — apply equal delta to all others, clamping to 0.
  // Any deficit from clamping is returned to focus.
  const clamped = Math.min(Math.max(0, newValue), 100);
  result[focusKey] = clamped;
  const remainder = 100 - clamped;
  const others = SLIDER_KEYS.filter((k) => k !== focusKey);
  const currentOthersSum = others.reduce((acc, k) => acc + result[k], 0);
  const diff = remainder - currentOthersSum;
  const delta = diff / others.length;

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
