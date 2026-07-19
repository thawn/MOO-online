import type { PlanetWithStats, Ship, DiplomaticState, PlayerPublic } from '@mooo/shared';
import { treatyAllowsCombat } from '@mooo/shared';
import { api as gameApi } from '../../api/client.js';

export interface ColonizationCtx {
  landPodCounts: Record<number, number>;
  invadeCounts: Record<number, number>;
  loading: boolean;
  error: string;
  confirmPending: { message: string; resolve: (confirmed: boolean) => void } | null;

  currentPlayerId: number;
  ownedPlanets: PlanetWithStats[];
  exploredPlanets: PlanetWithStats[];
  colonyPodShipsAtStar: Ship[];
  troopPodShipsNotOnSelectedPlanet: Ship[];
  diplomaticStatesStore: DiplomaticState[];
  opponents: PlayerPublic[];

  gameStoreLoad: (playerId: number) => Promise<void>;
}

/* ---- helpers ---- */

function checkWarState(ctx: ColonizationCtx, opponentId: number): boolean {
  const ds = ctx.diplomaticStatesStore.find((d) => d.opponentId === opponentId);
  return ds?.state === 'war';
}

function opponentName(ctx: ColonizationCtx, opponentId: number): string {
  const opp = ctx.opponents.find((o) => o.id === opponentId);
  return opp ? opp.name : `Player ${opponentId}`;
}

/* ---- colonization actions ---- */

/** Handle landing colonists from pod ships onto an owned planet. */
async function handleLandColonists(ctx: ColonizationCtx, planetId: number) {
  const count = ctx.landPodCounts[planetId] ?? 1;
  const shipIds = ctx.colonyPodShipsAtStar.slice(0, count).map((s) => s.id);
  if (shipIds.length === 0) return;
  ctx.loading = true;
  ctx.error = '';
  try {
    await gameApi.landColonists({
      currentPlayer: ctx.currentPlayerId,
      planet_id: planetId,
      ship_ids: shipIds,
    });
    await ctx.gameStoreLoad(ctx.currentPlayerId);
  } catch (e) {
    ctx.error = e instanceof Error ? e.message : String(e);
  } finally {
    ctx.loading = false;
  }
}

/** Send selected troop pod ships to orbit the target enemy planet. */
async function handleLandTroops(ctx: ColonizationCtx, targetPlanetId: number) {
  const allPlanets = [...ctx.ownedPlanets, ...ctx.exploredPlanets];
  const targetPlanet = allPlanets.find((p) => p.id === targetPlanetId);
  let invadeIgnoreTreaty = false;
  if (targetPlanet?.owner_id != null) {
    const ownerDs = ctx.diplomaticStatesStore.find((d) => d.opponentId === targetPlanet.owner_id);
    const hasNag = ownerDs?.treaty && !treatyAllowsCombat(ownerDs.treaty);
    if (hasNag) {
      const confirmed = await new Promise<boolean>((resolve) => {
        ctx.confirmPending = {
          message: `You have a Non-Aggression Pact with ${opponentName(ctx, targetPlanet.owner_id!)}. Invading their planet will break the pact and is an act of war. Proceed?`,
          resolve,
        };
      });
      if (!confirmed) return;
      invadeIgnoreTreaty = true;
    } else if (!checkWarState(ctx, targetPlanet.owner_id)) {
      const confirmed = await new Promise<boolean>((resolve) => {
        ctx.confirmPending = {
          message: `You are not at war with ${opponentName(ctx, targetPlanet.owner_id!)}. Invading their planet will likely trigger hostilities and severely damage diplomatic relations. Proceed?`,
          resolve,
        };
      });
      if (!confirmed) return;
    }
  }
  const count = ctx.invadeCounts[targetPlanetId] ?? 1;
  ctx.loading = true;
  ctx.error = '';
  try {
    const shipIds = ctx.troopPodShipsNotOnSelectedPlanet.slice(0, count).map((s) => s.id);
    await gameApi.landTroops({
      currentPlayer: ctx.currentPlayerId,
      ship_ids: shipIds,
      dest_planet_id: targetPlanetId,
      ignore_treaty: invadeIgnoreTreaty,
    });
    await ctx.gameStoreLoad(ctx.currentPlayerId);
  } catch (e) {
    ctx.error = e instanceof Error ? e.message : String(e);
  } finally {
    ctx.loading = false;
  }
}

export { handleLandColonists, handleLandTroops };
