/**
 * Validate that the five resource sliders sum to exactly 100.
 * Throws if they do not. Returns the planet unchanged if valid.
 * Ported from PHP Planets::ensure_slider_sum().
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

  if (sum !== 100) {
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
 * Redistribute slider values so they always sum to 100.
 * The changed slider takes its new value; the difference is spread across the others
 * proportionally. Ported from JS custom.js Planets.prototype.adjustSliders().
 *
 * When the optional game-state parameters are supplied, auto-adjustments are applied
 * first (before redistribution):
 * - If industry >= max_industry, industryResources is forced to 0.
 * - ecoResources is raised to the minimum needed to avoid generating new pollution
 *   (ceil(clean_eco_cost / current_gdp * 100)), provided current_gdp > 0.
 * These rules correspond to the old autoAdjustSliders behaviour.
 */
export function adjustSliders(
  sliders: Sliders,
  changedKey: keyof Sliders,
  newValue: number,
  industry?: number,
  max_industry?: number,
  clean_eco_cost?: number,
  current_gdp?: number,
): Sliders {
  let result = { ...sliders, [changedKey]: newValue };

  // ── Auto-adjustments (game pressure) ─────────────────────────────────────
  if (industry !== undefined && max_industry !== undefined && industry >= max_industry && result.industryResources > 0) {
    result = _redistribute(result, 'industryResources', 0);
  }
  if (clean_eco_cost !== undefined && current_gdp !== undefined && current_gdp > 0) {
    const minEco = Math.ceil((clean_eco_cost / current_gdp) * 100);
    if (result.ecoResources < minEco) {
      result = _redistribute(result, 'ecoResources', minEco);
    }
  }

  // ── User-requested change ─────────────────────────────────────────────────
  return _redistribute(result, changedKey, result[changedKey]);
}

/**
 * Internal: set `key` to `value` and redistribute the remainder among the other
 * sliders proportionally (or equally when all others are zero). Always sums to 100.
 */
function _redistribute(sliders: Sliders, key: keyof Sliders, value: number): Sliders {
  const result = { ...sliders, [key]: value };
  const others = SLIDER_KEYS.filter((k) => k !== key);
  const othersSum = others.reduce((acc, k) => acc + result[k], 0);
  const remainder = 100 - value;

  if (othersSum === 0) {
    // Distribute equally
    const share = Math.floor(remainder / others.length);
    let leftover = remainder - share * others.length;
    for (const k of others) {
      result[k] = share + (leftover-- > 0 ? 1 : 0);
    }
  } else {
    // Distribute proportionally
    let distributed = 0;
    for (let i = 0; i < others.length - 1; i++) {
      const k = others[i];
      result[k] = Math.round((result[k] / othersSum) * remainder);
      distributed += result[k];
    }
    result[others[others.length - 1]] = remainder - distributed;
  }

  return result;
}

/**
 * Apply a user-initiated slider change, keeping the sum exactly 100.
 *
 * Two cases depending on whether the user moved the focus slider or another one:
 *
 * A) changedKey !== focusKey  (user moved a non-focus slider)
 *    The focus slider absorbs the entire difference.
 *    Ecology is untouched (it is neither the changed nor the focus key,
 *    unless the user explicitly set focus to ecoResources).
 *    newValue is clamped so focus stays >= 0.
 *
 * B) changedKey === focusKey  (user moved the focus slider itself)
 *    Ecology is never touched. The budget available to the focus slider is
 *    capped at 100 - ecoResources. The difference is absorbed by the remaining
 *    non-eco, non-focus sliders, reduced proportionally to their current values.
 *    If all those sliders are already 0 the excess is distributed equally.
 *
 * The sum is always exactly 100.
 *
 * Game-state parameters are forwarded to adjustSliders so that industry-cap and
 * pollution-prevention auto-adjustments are applied before the user change.
 */
export function applySliderChange(
  sliders: Sliders,
  changedKey: keyof Sliders,
  newValue: number,
  focusKey: keyof Sliders,
  industry: number,
  max_industry: number,
  clean_eco_cost: number,
  current_gdp: number,
): Sliders {
  // Apply game-pressure auto-adjustments first (industry cap, eco minimum).
  // We use a no-op user change (set changedKey to its current value) so only
  // the auto-adjustment side-effects are applied before we run the user logic.
  let adjusted = { ...sliders };
  if (industry >= max_industry && adjusted.industryResources > 0) {
    adjusted = _redistribute(adjusted, 'industryResources', 0);
  }
  if (current_gdp > 0) {
    const minEco = Math.ceil((clean_eco_cost / current_gdp) * 100);
    if (adjusted.ecoResources < minEco) {
      adjusted = _redistribute(adjusted, 'ecoResources', minEco);
    }
  }

  if (changedKey !== focusKey) {
    // ── Case A: non-focus slider moved — focus absorbs remainder ──────────────
    const effectiveFocus: keyof Sliders =
      focusKey !== changedKey
        ? focusKey
        : SLIDER_KEYS.find((k) => k !== changedKey)!;

    const fixedSum = SLIDER_KEYS
      .filter((k) => k !== changedKey && k !== effectiveFocus)
      .reduce((acc, k) => acc + adjusted[k], 0);

    const maxAllowed = 100 - fixedSum;
    const clampedValue = Math.min(Math.max(0, newValue), maxAllowed);

    const result = { ...adjusted, [changedKey]: clampedValue };
    result[effectiveFocus] = 100 - clampedValue - fixedSum;
    return result;
  }

  // ── Case B: focus slider moved — reduce non-eco others proportionally ──────
  if (focusKey !== 'ecoResources') {
    // Ecology is protected: focus capped at 100 - ecoResources
    const eco = adjusted.ecoResources;
    const maxFocus = 100 - eco;
    const clampedValue = Math.min(Math.max(0, newValue), maxFocus);

    const othersNeeded = 100 - clampedValue - eco;
    const otherKeys = SLIDER_KEYS.filter((k) => k !== focusKey && k !== 'ecoResources');
    const othersSum = otherKeys.reduce((acc, k) => acc + adjusted[k], 0);

    const result = { ...adjusted, [focusKey]: clampedValue };

    if (othersSum === 0) {
      const share = Math.floor(othersNeeded / otherKeys.length);
      let leftover = othersNeeded - share * otherKeys.length;
      for (const k of otherKeys) {
        result[k] = share + (leftover-- > 0 ? 1 : 0);
      }
    } else {
      let distributed = 0;
      for (let i = 0; i < otherKeys.length - 1; i++) {
        const k = otherKeys[i];
        result[k] = Math.round((adjusted[k] / othersSum) * othersNeeded);
        distributed += result[k];
      }
      result[otherKeys[otherKeys.length - 1]] = othersNeeded - distributed;
    }

    return result;
  }

  // focus === 'ecoResources': user moved the eco slider directly — distribute
  // among all other sliders proportionally (no eco-protection needed).
  const clampedValue = Math.min(Math.max(0, newValue), 100);
  const othersNeeded = 100 - clampedValue;
  const otherKeys = SLIDER_KEYS.filter((k) => k !== 'ecoResources');
  const othersSum = otherKeys.reduce((acc, k) => acc + adjusted[k], 0);

  const result = { ...adjusted, ecoResources: clampedValue };

  if (othersSum === 0) {
    const share = Math.floor(othersNeeded / otherKeys.length);
    let leftover = othersNeeded - share * otherKeys.length;
    for (const k of otherKeys) {
      result[k] = share + (leftover-- > 0 ? 1 : 0);
    }
  } else {
    let distributed = 0;
    for (let i = 0; i < otherKeys.length - 1; i++) {
      const k = otherKeys[i];
      result[k] = Math.round((adjusted[k] / othersSum) * othersNeeded);
      distributed += result[k];
    }
    result[otherKeys[otherKeys.length - 1]] = othersNeeded - distributed;
  }

  return result;
}
