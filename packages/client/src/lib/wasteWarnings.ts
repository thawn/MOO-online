import type { WasteWarning, SliderKey } from '@mooo/shared';
import {
  detectResourceWaste,
  calculateResearchOutput,
  computeTechBonuses,
  applySliderChange,
  ensureSliderSum,
  SLIDER_KEYS,
} from '@mooo/shared';
import type {
  PlanetWithStats,
  Player,
  PlanetSpecialBonus,
  ApiResearchState,
  ShipHullSize,
  ShipComponent,
} from '@mooo/shared';

export interface WasteDetectionParams {
  ownedPlanets: PlanetWithStats[];
  currentPlayerData: Player;
  planetSpecials: PlanetSpecialBonus[];
  buildQueues: any;
  researchState: ApiResearchState;
  hullSizes: ShipHullSize[];
  shipComponents: ShipComponent[];
  livePlanetSliders: Record<number, Record<SliderKey, number>>;
}

/** Detect resource waste warnings from current game state. */
export function detectWasteWarnings(params: WasteDetectionParams): WasteWarning[] {
  const {
    ownedPlanets,
    currentPlayerData,
    planetSpecials,
    buildQueues,
    researchState,
    hullSizes,
    shipComponents,
    livePlanetSliders,
  } = params;
  const studiedTechs = researchState.visibleTechs.filter((t) =>
    researchState.researchedTechIds.includes(t.id)
  );
  const techBonusesR = computeTechBonuses(studiedTechs);
  const effectivePlanets = ownedPlanets.map((planet) =>
    livePlanetSliders[planet.id] ? { ...planet, ...livePlanetSliders[planet.id] } : planet
  );
  const researchPerTurn = effectivePlanets.reduce(
    (total, planet) =>
      total + calculateResearchOutput(planet, currentPlayerData, planetSpecials, techBonusesR),
    0
  );
  return detectResourceWaste({
    planets: effectivePlanets,
    player: currentPlayerData,
    planetSpecials,
    buildQueues,
    research: { ...researchState, researchPerTurn },
    techBonuses: techBonusesR,
    hullSizes,
    shipComponents,
  });
}

export interface EcoFixResult {
  success: boolean;
  newSliders?: Record<SliderKey, number>;
}

export function applyEcoSliderFix(
  sliders: Record<SliderKey, number>,
  value: number,
  focus: SliderKey,
  locked: ReadonlySet<SliderKey>
): Record<SliderKey, number> {
  let fixed = applySliderChange(sliders, 'ecoResources', value, focus, locked);
  if (focus !== 'ecoResources' || fixed.ecoResources >= value) return fixed;

  const unavailable = new Set(locked);
  for (const _ of SLIDER_KEYS) {
    for (const key of SLIDER_KEYS) {
      if (key !== focus && fixed[key] <= 0) unavailable.add(key);
    }
    const next = applySliderChange(fixed, 'ecoResources', value, focus, unavailable);
    if (next.ecoResources <= fixed.ecoResources) break;
    fixed = next;
    if (fixed.ecoResources >= value) break;
  }
  return fixed;
}

/** Apply the eco slider fix for a single planet. Returns the new slider values. */
export function computeEcoFix(
  warning: WasteWarning,
  planet: PlanetWithStats,
  currentSliders: Record<SliderKey, number> | undefined
): EcoFixResult {
  if (!warning.suggestedFixValue || warning.sliderKey !== 'ecoResources') return { success: false };
  const sliders = currentSliders
    ? { ...currentSliders }
    : {
        shipResources: planet.shipResources,
        defenseResources: planet.defenseResources,
        industryResources: planet.industryResources,
        ecoResources: planet.ecoResources,
        researchResources: planet.researchResources,
      };
  const focus = planet.focus as SliderKey;
  const fixed = applyEcoSliderFix(sliders, warning.suggestedFixValue, focus, new Set());
  try {
    ensureSliderSum(fixed);
  } catch {
    return { success: false };
  }
  return { success: true, newSliders: fixed };
}

/** Compute ship waste warnings map (star id -> has waste). */
export function computeShipWasteMap(wasteWarnings: WasteWarning[]): Map<number, boolean> {
  return new Map(
    wasteWarnings
      .filter((w) => w.starId != null && (w.type === 'ship-no-queue' || w.type === 'ship-excess'))
      .map((w) => [w.starId!, true])
  );
}

/** Find the highlight slider key for a planet from waste warnings. */
export function getHighlightForPlanet(
  wasteWarnings: WasteWarning[],
  planetId: number
): SliderKey | null {
  const warn = wasteWarnings.find((w) => w.planetId === planetId && w.sliderKey);
  return warn?.sliderKey ?? null;
}
