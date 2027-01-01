import type {
  PlanetWithStats,
  Player,
  PlanetSpecialBonus,
  ApiResearchState,
  ShipHullSize,
  ShipComponent,
  WasteWarning,
  TechCategory,
  SliderKey,
  EffectivePlanetAllocation,
} from '@mooo/shared';
import {
  detectWasteWarnings as detectWasteWarningsFn,
  computeEcoFix,
  computeShipWasteMap,
  getHighlightForPlanet,
} from '../wasteWarnings.js';

export interface WasteCx {
  wasteWarnings: WasteWarning[];
  wasteModalOpen: boolean;
  wasteHighlightCat: TechCategory | null;
  livePlanetSliders: Record<number, Record<SliderKey, number>>;
  planetAllocations: Record<number, EffectivePlanetAllocation>;
  activeTab: 'map' | 'sidebar';
  researchOpen: boolean;
  settingsAutoFixEcology: boolean;
  loading: boolean;
  error: string;

  currentPlayerId: number;
  currentPlayerData: Player | null;
  ownedPlanets: PlanetWithStats[];
  exploredPlanets: PlanetWithStats[];
  gameConfig: {
    planetSpecials: PlanetSpecialBonus[];
    shipBuildQueues: any;
    hullSizes: ShipHullSize[];
    shipComponents: ShipComponent[];
  };
  researchState: ApiResearchState;
  techBonuses: Record<string, number>;

  gameStoreLoad: (playerId: number) => Promise<void>;
  gameStoreEndTurn: (playerId: number) => Promise<void>;
  queuePlanetUpdate: (planetId: number, key: SliderKey, value: number) => void;
  handleSelectStar: (starId: number) => void;
  handleSelectPlanet: (planet: PlanetWithStats) => void;
  centerMapOnStar: (starId: number) => void;
}

/**
 * End current turn and refresh game state for active player.
 *
 * @returns Promise resolved after state refresh.
 */
export async function handleEndTurn(ctx: WasteCx) {
  if (!ctx.currentPlayerData) return;
  const warnings = detectWasteWarningsFn({
    ownedPlanets: ctx.ownedPlanets,
    currentPlayerData: ctx.currentPlayerData,
    planetSpecials: ctx.gameConfig.planetSpecials,
    buildQueues: ctx.gameConfig.shipBuildQueues,
    researchState: ctx.researchState,
    techBonuses: ctx.techBonuses,
    hullSizes: ctx.gameConfig.hullSizes,
    shipComponents: ctx.gameConfig.shipComponents,
    planetAllocations: ctx.planetAllocations,
  });
  if (warnings.length > 0) {
    // Auto-fix eco warnings if enabled
    if (ctx.settingsAutoFixEcology) {
      let remaining: WasteWarning[] = [];
      for (const warning of warnings) {
        if (warning.sliderKey === 'ecoResources' && warning.suggestedFixValue !== undefined) {
          if (!applyEcoFix(ctx, warning)) {
            remaining.push(warning);
          }
        } else {
          remaining.push(warning);
        }
      }
      if (remaining.length === 0) {
        // All warnings were eco and auto-fixed — end turn directly
        doEndTurn(ctx);
        return;
      }
      ctx.wasteWarnings = remaining;
    } else {
      ctx.wasteWarnings = warnings;
    }
    ctx.wasteModalOpen = true;
    return;
  }
  doEndTurn(ctx);
}

export async function doEndTurn(ctx: WasteCx) {
  ctx.loading = true;
  ctx.error = '';
  try {
    await ctx.gameStoreEndTurn(ctx.currentPlayerId);
  } catch (e) {
    ctx.error = e instanceof Error ? e.message : String(e);
  } finally {
    ctx.loading = false;
  }
}

export function dismissWasteModal(ctx: WasteCx, navigate: boolean) {
  ctx.wasteModalOpen = false;
  if (!navigate) {
    ctx.wasteHighlightCat = null;
    return;
  }
  if (!ctx.wasteWarnings[0]) return;
  navigateToWarning(ctx, ctx.wasteWarnings[0]);
}

/** Navigate to the warning's planet panel or research modal (for clicking on a warning item or "Review & Fix"). */
export function navigateToWarning(ctx: WasteCx, warning: WasteWarning) {
  if (warning.researchCategory) {
    ctx.wasteHighlightCat = warning.researchCategory;
    ctx.researchOpen = true;
    return;
  }
  if (warning.starId !== undefined) {
    ctx.activeTab = 'sidebar';
    ctx.handleSelectStar(warning.starId);
    ctx.centerMapOnStar(warning.starId);
    if (warning.planetId !== undefined) {
      const p = [...ctx.ownedPlanets, ...ctx.exploredPlanets].find(
        (pl) => pl.id === warning.planetId
      );
      if (p) ctx.handleSelectPlanet(p);
    }
  }
}

/**
 * Apply the eco slider fix for a single planet, updating livePlanetSliders
 * and queueing the update. Mirrors the Fix button in PlanetPanel.
 */
export function applyEcoFix(ctx: WasteCx, warning: WasteWarning): boolean {
  if (!warning.planetId || !warning.suggestedFixValue || warning.sliderKey !== 'ecoResources')
    return false;
  const planet = ctx.ownedPlanets.find((p) => p.id === warning.planetId);
  if (!planet) return false;
  const result = computeEcoFix(warning, planet, ctx.planetAllocations[planet.id]?.sliders);
  if (!result.success || !result.newSliders) return false;
  ctx.livePlanetSliders = { ...ctx.livePlanetSliders, [planet.id]: result.newSliders };
  for (const k of Object.keys(result.newSliders) as SliderKey[]) {
    ctx.queuePlanetUpdate(planet.id, k, result.newSliders[k]);
  }
  return true;
}

/**
 * Apply a fix to an eco-related waste warning.
 */
export function fixEcoWarning(ctx: WasteCx, warning: WasteWarning) {
  if (!applyEcoFix(ctx, warning)) return;
  const idx = ctx.wasteWarnings.indexOf(warning);
  if (idx !== -1) {
    const updated = [...ctx.wasteWarnings];
    updated.splice(idx, 1);
    ctx.wasteWarnings = updated;
    if (updated.length === 0) {
      ctx.wasteModalOpen = false;
    }
  }
}

/**
 * Apply fixes to all eco-related warnings currently shown in the modal.
 */
export function fixAllWarnings(ctx: WasteCx) {
  let remaining: WasteWarning[] = [];
  for (const warning of ctx.wasteWarnings) {
    if (warning.sliderKey === 'ecoResources' && warning.suggestedFixValue !== undefined) {
      if (!applyEcoFix(ctx, warning)) {
        remaining.push(warning);
      }
    } else {
      remaining.push(warning);
    }
  }
  ctx.wasteWarnings = remaining;
  if (remaining.length === 0) {
    ctx.wasteModalOpen = false;
  }
}

export function getHighlightForPlanetFn(ctx: WasteCx, planetId: number): SliderKey | null {
  return getHighlightForPlanet(ctx.wasteWarnings, planetId);
}

/** Whether the currently selected star has ship production waste warnings. */
export function shipWaste(ctx: WasteCx): Map<number, boolean> {
  return computeShipWasteMap(ctx.wasteWarnings);
}

/** Re-run waste detection after a build-queue mutation (build, remove, reorder). */
export function refreshWasteWarnings(ctx: WasteCx) {
  if (!ctx.currentPlayerData) return;
  const newWarnings = detectWasteWarningsFn({
    ownedPlanets: ctx.ownedPlanets,
    currentPlayerData: ctx.currentPlayerData,
    planetSpecials: ctx.gameConfig.planetSpecials,
    buildQueues: ctx.gameConfig.shipBuildQueues,
    researchState: ctx.researchState,
    techBonuses: ctx.techBonuses,
    hullSizes: ctx.gameConfig.hullSizes,
    shipComponents: ctx.gameConfig.shipComponents,
    planetAllocations: ctx.planetAllocations,
  });
  ctx.wasteWarnings = newWarnings;
  if (newWarnings.length === 0) {
    ctx.wasteModalOpen = false;
  }
}
