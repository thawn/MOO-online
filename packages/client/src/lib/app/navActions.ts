import type { Player, PlanetWithStats } from '@mooo/shared';
import { tick } from 'svelte';
import { api as gameApi } from '../../api/client.js';

export interface NavCtx {
  selectedStar: number | null;
  selectedPlanetId: number | null;
  sidebarEl: HTMLElement | null;
  systemFocusSaving: boolean;
  empireFocusSaving: boolean;
  deploymentSourceStarId: number | null;
  changeAllForStarId: number | null;

  currentPlayerId: number;
  currentPlayerData: Player | null;
  ownedPlanets: PlanetWithStats[];
  exploredPlanets: PlanetWithStats[];

  gameStoreLoad: (playerId: number) => Promise<void>;
  selectPlanet: (starId: number, planetId: number) => void;
  getSelectedPlanetForStar: (starId: number) => number | null;
  sidebarScrollKeyPrefix: string;
}

/* ---- sidebar scroll ---- */

function saveSidebarScroll(ctx: NavCtx) {
  if (ctx.sidebarEl && ctx.selectedStar !== null) {
    try {
      localStorage.setItem(
        ctx.sidebarScrollKeyPrefix + ctx.selectedStar,
        String(ctx.sidebarEl.scrollTop)
      );
    } catch {
      /* ignore */
    }
  }
}

async function restoreSidebarScroll(ctx: NavCtx) {
  await tick();
  if (ctx.sidebarEl && ctx.selectedStar !== null) {
    try {
      const raw = localStorage.getItem(ctx.sidebarScrollKeyPrefix + ctx.selectedStar);
      ctx.sidebarEl.scrollTop = raw ? Number(raw) || 0 : 0;
    } catch {
      /* ignore */
    }
  }
}

function onSidebarScroll(ctx: NavCtx) {
  saveSidebarScroll(ctx);
}

/* ---- navigation ---- */

async function handleSelectStar(ctx: NavCtx, starId: number) {
  ctx.selectedStar = starId;
  const remembered = ctx.getSelectedPlanetForStar(ctx.selectedStar);
  const allForStar = [...ctx.ownedPlanets, ...ctx.exploredPlanets].filter(
    (p) => p.star_id === ctx.selectedStar
  );
  const planet = allForStar.find((p) => p.id === remembered) ?? allForStar[0] ?? null;
  ctx.selectedPlanetId = planet?.id ?? null;
  await restoreSidebarScroll(ctx);
  if (ctx.deploymentSourceStarId !== null && ctx.deploymentSourceStarId !== ctx.selectedStar) {
    ctx.deploymentSourceStarId = null;
  }
  if (ctx.changeAllForStarId !== null && ctx.changeAllForStarId !== ctx.selectedStar) {
    ctx.changeAllForStarId = null;
  }
}

async function handleSelectPlanet(ctx: NavCtx, planet: PlanetWithStats) {
  ctx.selectedPlanetId = planet.id;
  if (ctx.selectedStar !== null) {
    ctx.selectPlanet(ctx.selectedStar, planet.id);
  }
  await restoreSidebarScroll(ctx);
}

function selectHomeworld(ctx: NavCtx) {
  const hw = ctx.ownedPlanets.find((p) => p.name === ctx.currentPlayerData?.homeworld_name);
  if (hw && ctx.selectedStar !== hw.star_id) {
    handleSelectStar(ctx, hw.star_id);
  }
}

/* ---- focus ---- */

async function setSystemFocus(ctx: NavCtx, starId: number, focus: string | null) {
  if (ctx.systemFocusSaving) return;
  ctx.systemFocusSaving = true;
  try {
    await gameApi.storeUserInput({
      currentPlayer: ctx.currentPlayerId,
      stars: { [starId]: { system_focus: focus } },
    });
    await ctx.gameStoreLoad(ctx.currentPlayerId);
  } finally {
    ctx.systemFocusSaving = false;
  }
}

async function setEmpireFocus(ctx: NavCtx, focus: string) {
  if (!ctx.currentPlayerData || ctx.empireFocusSaving) return;
  ctx.empireFocusSaving = true;
  try {
    await gameApi.storeUserInput({
      currentPlayer: ctx.currentPlayerId,
      players: { [ctx.currentPlayerData.id]: { empire_focus: focus } },
    });
    await ctx.gameStoreLoad(ctx.currentPlayerId);
  } catch {
    // Silently fail for dropdown UX
  } finally {
    ctx.empireFocusSaving = false;
  }
}

export {
  saveSidebarScroll,
  restoreSidebarScroll,
  onSidebarScroll,
  handleSelectStar,
  handleSelectPlanet,
  selectHomeworld,
  setSystemFocus,
  setEmpireFocus,
};
