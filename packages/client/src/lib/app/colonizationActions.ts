import type { PlanetWithStats, Ship, DiplomaticState, PlayerPublic } from '@mooo/shared';
import { api as gameApi } from '../../api/client.js';
import {
  buildTargetOptions,
  defaultTargetSelection,
  findProtectedTreaty,
  opponentName,
} from '../diplomacy.js';
import { requestTargetSelection } from '../confirmAction.js';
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
    const targets = buildTargetOptions(ctx.diplomaticStatesStore, ctx.opponents, [ownerId]);
    const selected = await requestTargetSelection({
      title: 'Confirm invasion',
      message: `Invade ${targetPlanet.name} (${opponentName(ctx.opponents, ownerId)})?`,
      targets,
      defaultSelectedIds: defaultTargetSelection(targets),
      requireSelection: true,
      confirmLabel: 'Confirm Invasion',
    });
    if (selected === null || !selected.includes(ownerId)) return;
    if (findProtectedTreaty(ctx.diplomaticStatesStore, ownerId)) invadeIgnoreTreaty = true;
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
