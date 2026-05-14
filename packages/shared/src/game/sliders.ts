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
 */
export function adjustSliders(
  sliders: Sliders,
  changedKey: keyof Sliders,
  newValue: number,
): Sliders {
  const result = { ...sliders, [changedKey]: newValue };
  const others = SLIDER_KEYS.filter((k) => k !== changedKey);
  const othersSum = others.reduce((acc, k) => acc + result[k], 0);
  const remainder = 100 - newValue;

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
 * Auto-adjust sliders for pollution prevention and industry cap.
 * - If industry >= max_industry, zero out industryResources and add to ecoResources.
 * - Ensure ecoResources >= clean_eco_cost / current_gdp * 100 (minimum to avoid new pollution).
 * Ported from JS custom.js Planets.prototype.autoAdjustSliders().
 */
export function autoAdjustSliders(
  sliders: Sliders,
  industry: number,
  max_industry: number,
  clean_eco_cost: number,
  current_gdp: number,
): Sliders {
  let result = { ...sliders };

  // If industry is maxed, free up industryResources
  if (industry >= max_industry && result.industryResources > 0) {
    result = adjustSliders(result, 'industryResources', 0);
  }

  // Ensure enough eco to avoid generating pollution
  if (current_gdp > 0) {
    const minEco = Math.ceil((clean_eco_cost / current_gdp) * 100);
    if (result.ecoResources < minEco) {
      result = adjustSliders(result, 'ecoResources', minEco);
    }
  }

  return result;
}
