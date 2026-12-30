/**
 * Generic internal helpers for any set of sliders that must sum to 100.
 */

const SLIDER_BOUNDARY_EPSILON = 1e-9;

/**
 * Remove floating-point noise at the slider bounds so values like
 * `-6.2e-15` or `100.00000000000001` become exact 0/100.
 */
export function normalizeSliderValue(value: number): number {
  if (!Number.isFinite(value)) return value;
  if (Math.abs(value) <= SLIDER_BOUNDARY_EPSILON) return 0;
  if (Math.abs(value - 100) <= SLIDER_BOUNDARY_EPSILON) return 100;
  return value;
}

function normalizeSliderRecord<T extends string>(
  record: Record<T, number>,
  keys: readonly T[]
): Record<T, number> {
  for (const key of keys) record[key] = normalizeSliderValue(record[key]);
  return record;
}

/**
 * Validate that a slider group sums to exactly 100 (within floating-point tolerance).
 */
function ensureSum<T extends string>(
  sliders: Partial<Record<T, number>>,
  keys: readonly T[],
  label: string
): void {
  const sum = keys.reduce((acc, k) => acc + (sliders[k] ?? 0), 0);
  if (Math.abs(sum - 100) > 0.01) {
    throw new Error(`The total sum of all ${label} allocation sliders must be 100 (got ${sum}).`);
  }
}

/**
 * Apply a user-initiated slider change for any slider group.
 *
 * - changedKey !== focusKey: the focus slider absorbs the entire difference;
 *   all other sliders (including locked ones) are untouched.
 * - changedKey === focusKey: the delta is distributed equally among unlocked,
 *   non-focus sliders. Locked sliders are frozen. If any slider would go below
 *   0 it is clamped to 0 and the deficit is returned to focus.
 *
 * Slider values are floating-point; no rounding is applied.
 */
function applyChangeGeneric<T extends string>(
  sliders: Partial<Record<T, number>>,
  keys: readonly T[],
  changedKey: T,
  newValue: number,
  focusKey: T,
  lockedKeys: ReadonlySet<T> = new Set()
): Record<T, number> {
  const result = Object.fromEntries(keys.map((k) => [k, sliders[k] ?? 0])) as Record<T, number>;

  if (changedKey !== focusKey) {
    // Focus slider absorbs the change; all others stay fixed.
    const fixedSum = keys
      .filter((k) => k !== changedKey && k !== focusKey)
      .reduce((acc, k) => acc + result[k], 0);

    const clamped = Math.min(Math.max(0, newValue), Math.max(0, 100 - fixedSum));
    result[changedKey] = clamped;
    result[focusKey] = Math.max(0, 100 - clamped - fixedSum);
    return normalizeSliderRecord(result, keys);
  }

  // Focus slider moved — apply equal delta to unlocked others, clamping to 0.
  // Any deficit from clamping is returned to focus.
  const others = keys.filter((k) => k !== focusKey && !lockedKeys.has(k));
  const lockedSum = keys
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

  return normalizeSliderRecord(result, keys);
}

/**
 * Transfer the old focus slider's value to the new focus slider, setting the
 * old focus to 0. All other sliders are untouched. No-op when old === new.
 */
function transferFocusGeneric<T extends string>(
  sliders: Partial<Record<T, number>>,
  keys: readonly T[],
  oldFocus: T,
  newFocus: T
): Record<T, number> {
  if (oldFocus === newFocus) return sliders as Record<T, number>;
  const normalized = Object.fromEntries(keys.map((k) => [k, sliders[k] ?? 0])) as Record<T, number>;
  const transferred = {
    ...normalized,
    [newFocus]: normalized[newFocus] + normalized[oldFocus],
    [oldFocus]: 0,
  };
  return normalizeSliderRecord(transferred, keys);
}

/**
 * Compute the upper bound for each slider so the UI range input thumb can't
 * overshoot the budget provided by the focus or locked sliders.
 *
 * For the focus slider: 100 - sum of locked non-focus sliders.
 * For a non-focus slider: 100 - sum of all other non-focus sliders.
 */
function computeSliderMaxGeneric<T extends string>(
  keys: readonly T[],
  values: Partial<Record<T, number>>,
  focusKey: T,
  lockedKeys: ReadonlySet<T>
): Record<T, number> {
  const out = {} as Record<T, number>;
  for (const key of keys) {
    if (key === focusKey) {
      const lockedSum = keys
        .filter((k) => k !== focusKey && lockedKeys.has(k))
        .reduce((s, k) => s + (values[k] ?? 0), 0);
      out[key] = normalizeSliderValue(Math.max(0, 100 - lockedSum));
    } else {
      const fixedSum = keys
        .filter((k) => k !== key && k !== focusKey)
        .reduce((s, k) => s + (values[k] ?? 0), 0);
      out[key] = normalizeSliderValue(Math.max(0, 100 - fixedSum));
    }
  }
  return out;
}

// ================================================================
// Planet resource sliders (unchanged public API)
// ================================================================

/**
 * Validate that the five resource sliders sum to exactly 100 (within floating-point tolerance).
 */
export function ensureSliderSum(planet: {
  shipResources: number;
  defenseResources: number;
  industryResources: number;
  ecoResources: number;
  researchResources: number;
}): void {
  ensureSum(
    planet,
    [
      'shipResources',
      'defenseResources',
      'industryResources',
      'ecoResources',
      'researchResources',
    ] as const,
    'resource'
  );
}

export type SliderKey =
  'shipResources' | 'defenseResources' | 'industryResources' | 'ecoResources' | 'researchResources';

export type Sliders = Record<SliderKey, number>;

export const SLIDER_KEYS: SliderKey[] = [
  'shipResources',
  'defenseResources',
  'industryResources',
  'ecoResources',
  'researchResources',
];

function parseLockedSet<T extends string>(raw: string, validKeys: readonly T[]): Set<T> {
  if (!raw) return new Set();
  const validSet = new Set<string>(validKeys);
  const result = new Set<T>();
  for (const token of raw.split(',')) {
    const key = token.trim();
    if (validSet.has(key)) result.add(key as T);
  }
  return result;
}

function serializeLockedSet<T>(locked: ReadonlySet<T>): string {
  return [...locked].join(',');
}

export function parseLockedSliders(raw: string): Set<SliderKey> {
  return parseLockedSet(raw, SLIDER_KEYS);
}

export function serializeLockedSliders(locked: ReadonlySet<SliderKey>): string {
  return serializeLockedSet(locked);
}

/**
 * Transfer the old focus slider's value to the new focus slider, setting the
 * old focus to 0. All other sliders are untouched. No-op when old === new.
 */
export function transferFocus(sliders: Sliders, oldFocus: SliderKey, newFocus: SliderKey): Sliders {
  return transferFocusGeneric(sliders, SLIDER_KEYS, oldFocus, newFocus);
}

/**
 * Transfer the old focus slider's value to the new focus slider, but never
 * let ecoResources drop below `minEco`.  If oldFocus is not ecoResources,
 * behaves exactly like `transferFocus`.  If eco would end up below `minEco`,
 * the transfer is clamped — only `ecoResources - minEco` moves to the new focus.
 * Returns the original sliders unchanged when nothing can be transferred
 * (eco <= minEco).
 */
export function transferFocusWithMinEco(
  sliders: Sliders,
  oldFocus: SliderKey,
  newFocus: SliderKey,
  minEco: number
): Sliders {
  if (oldFocus === 'ecoResources' && minEco > 0) {
    const maintainable = Math.min(sliders.ecoResources, minEco);
    const transferable = sliders.ecoResources - maintainable;
    if (transferable > 0) {
      return {
        ...sliders,
        [newFocus]: sliders[newFocus] + transferable,
        ecoResources: maintainable,
      };
    }
    return sliders;
  }
  return transferFocusGeneric(sliders, SLIDER_KEYS, oldFocus, newFocus);
}

/**
 * Calculate the minimum eco slider percentage (0-100) needed to keep a planet
 * clean at maximum capacity (worst-case: max_pop + max industry).
 * Includes tech bonuses for waste, waste_cost, and industry_per_capita.
 * `margin` is an additive multiplier (e.g. 0.1 for 10% safety margin).
 */
export function getMinEcoPct(
  maxPop: number,
  ipc: number,
  waste: number,
  wasteCost: number,
  techBonuses?: Record<string, number>,
  margin = 0
): number {
  const t = (col: string) => techBonuses?.[col] ?? 1;
  const effIpc = ipc * t('industry_per_capita');
  const effWaste = waste * t('waste');
  const effWasteCost = wasteCost * t('waste_cost');

  const maxInd = maxPop * effIpc;
  const maxGdp = maxPop * 10 + maxInd;
  if (maxGdp <= 0) return 0;

  const maxCleanCost = maxInd * effWaste * effWasteCost;
  const base = (maxCleanCost / maxGdp) * 100;
  return Math.min(100, base * (1 + margin));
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
  lockedKeys: ReadonlySet<SliderKey> = new Set()
): Sliders {
  return applyChangeGeneric(sliders, SLIDER_KEYS, changedKey, newValue, focusKey, lockedKeys);
}

/**
 * Compute the upper bound for each slider so the UI range input thumb can't
 * overshoot the budget provided by the focus or locked sliders.
 *
 * For the focus slider: 100 - sum of locked non-focus sliders.
 * For a non-focus slider: 100 - sum of all other non-focus sliders.
 */
export function computeSliderMax(
  sliders: Sliders,
  focusKey: SliderKey,
  lockedKeys: ReadonlySet<SliderKey>
): Sliders {
  return computeSliderMaxGeneric(SLIDER_KEYS, sliders, focusKey, lockedKeys);
}

// ================================================================
// Research allocation sliders (reuses same logic)
// ================================================================

import type { PlayerResearchAllocation, TechCategory } from '../types/tech.js';
import { TECH_CATEGORIES } from '../config/generatedConstants.js';

/**
 * Validate that the five research allocation sliders sum to exactly 100.
 */
export function ensureAllocationSum(allocation: PlayerResearchAllocation): void {
  ensureSum(allocation, TECH_CATEGORIES, 'research allocation');
}

/**
 * Parse a comma-separated locked_categories string into a Set of valid TechCategories.
 */
export function parseLockedCategories(raw: string): Set<TechCategory> {
  return parseLockedSet(raw, TECH_CATEGORIES);
}

/** Serialize a Set of TechCategories to a comma-separated string for storage. */
export function serializeLockedCategories(locked: ReadonlySet<TechCategory>): string {
  return serializeLockedSet(locked);
}

/**
 * Transfer the old research focus's value to the new focus, setting the
 * old focus to 0. All other allocations are untouched. No-op when old === new.
 */
export function transferResearchFocus(
  allocation: PlayerResearchAllocation,
  oldFocus: TechCategory,
  newFocus: TechCategory
): PlayerResearchAllocation {
  const base = transferFocusGeneric(allocation, TECH_CATEGORIES, oldFocus, newFocus);
  return { ...base, focus: allocation.focus, lockedCategories: allocation.lockedCategories };
}

/**
 * Apply a research allocation slider change.
 * Same semantics as applySliderChange but operates on the 5 tech categories.
 */
export function applyResearchAllocationChange(
  allocation: PlayerResearchAllocation,
  changedCat: TechCategory,
  newValue: number,
  focusCat: TechCategory,
  lockedCats: ReadonlySet<TechCategory> = new Set()
): PlayerResearchAllocation {
  const base = applyChangeGeneric(
    allocation,
    TECH_CATEGORIES,
    changedCat,
    newValue,
    focusCat,
    lockedCats
  );
  return { ...base, focus: allocation.focus, lockedCategories: allocation.lockedCategories };
}

/**
 * Compute the upper bound for each research allocation slider so the UI range
 * input thumb can't overshoot the budget provided by the focus or locked categories.
 */
export function computeResearchAllocationMax(
  allocation: PlayerResearchAllocation,
  focusCat: TechCategory,
  lockedCats: ReadonlySet<TechCategory>
): Record<TechCategory, number> {
  return computeSliderMaxGeneric(TECH_CATEGORIES, allocation, focusCat, lockedCats);
}
