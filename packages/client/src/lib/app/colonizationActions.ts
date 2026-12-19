import type { PlanetWithStats, Ship, DiplomaticState, PlayerPublic } from '@mooo/shared';
import { api as gameApi } from '../../api/client.js';
import { findProtectedTreaty, isAtWar, opponentName } from '../diplomacy.js';
import { requestConfirmation } from '../confirmAction.js';
import { runGameAction } from '../actions.js';

export interface ColonizationCtx {
  landPodCounts: Record<number, number>;
  invadeCounts: Record<number, number>;
  loading: boolean;
  error: string;

  currentPlayerId: number;
  ownedPlanets: PlanetWithStats[];
  exploredPlanets: PlanetWithStats[];
  colonyPodShipsAtStar: Ship[];
  troopPodShipsNotOnSelectedPlanet: Ship[];
  diplomaticStatesStore: DiplomaticState[];
  opponents: PlayerPublic[];

  gameStoreLoad: (playerId: number) => Promise<void>;
}

/* ---- colonization actions ---- */

/** Handle landing colonists from pod ships onto an owned planet. */
async function handleLandColonists(ctx: ColonizationCtx, planetId: number) {
  const count = ctx.landPodCounts[planetId] ?? 1;
  const shipIds = ctx.colonyPodShipsAtStar.slice(0, count).map((s) => s.id);
  if (shipIds.length === 0) return;
  await runGameAction({
    call: () =>
      gameApi.landColonists({
        currentPlayer: ctx.currentPlayerId,
        planet_id: planetId,
        ship_ids: shipIds,
      }),
    currentPlayer: () => ctx.currentPlayerId,
    reloadGame: ctx.gameStoreLoad,
    status: ctx,
  });
}

/** Send selected troop pod ships to orbit the target enemy planet. */
async function handleLandTroops(ctx: ColonizationCtx, targetPlanetId: number) {
  const allPlanets = [...ctx.ownedPlanets, ...ctx.exploredPlanets];
  const targetPlanet = allPlanets.find((p) => p.id === targetPlanetId);
  let invadeIgnoreTreaty = false;
  if (targetPlanet?.owner_id != null) {
    const ownerId = targetPlanet.owner_id;
    if (findProtectedTreaty(ctx.diplomaticStatesStore, ownerId)) {
      const confirmed = await requestConfirmation(
        `You have a Non-Aggression Pact with ${opponentName(ctx.opponents, ownerId)}. Invading their planet will break the pact and is an act of war. Proceed?`
      );
      if (!confirmed) return;
      invadeIgnoreTreaty = true;
    } else if (!isAtWar(ctx.diplomaticStatesStore, ownerId)) {
      const confirmed = await requestConfirmation(
        `You are not at war with ${opponentName(ctx.opponents, ownerId)}. Invading their planet will likely trigger hostilities and severely damage diplomatic relations. Proceed?`
      );
      if (!confirmed) return;
    }
  }
  const count = ctx.invadeCounts[targetPlanetId] ?? 1;
  const shipIds = ctx.troopPodShipsNotOnSelectedPlanet.slice(0, count).map((s) => s.id);
  await runGameAction({
    call: () =>
      gameApi.landTroops({
        currentPlayer: ctx.currentPlayerId,
        ship_ids: shipIds,
        dest_planet_id: targetPlanetId,
        ignore_treaty: invadeIgnoreTreaty,
      }),
    currentPlayer: () => ctx.currentPlayerId,
    reloadGame: ctx.gameStoreLoad,
    status: ctx,
  });
}

export { handleLandColonists, handleLandTroops };
