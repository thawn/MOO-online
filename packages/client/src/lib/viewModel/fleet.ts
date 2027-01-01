import type { Ship } from '@mooo/shared';
import { computeSelectedTroopCountFn, computeInterceptTargets } from '../combat.js';
import type { GameViewContext } from './gameContext.js';

export function selectSelectedTroopCount(
  planetId: number,
  invadeCounts: Record<number, number>,
  troopPodShipsNotOnSelectedPlanet: Ship[],
  shipComponents: Parameters<typeof computeSelectedTroopCountFn>[3]
): number {
  return computeSelectedTroopCountFn(
    planetId,
    invadeCounts,
    troopPodShipsNotOnSelectedPlanet,
    shipComponents
  );
}

export function selectInterceptTargets(
  ctx: GameViewContext,
  interceptingShipId: number | null
): Ship[] {
  return computeInterceptTargets(
    interceptingShipId,
    ctx.ownShips,
    ctx.detectedShips,
    ctx.fleets,
    ctx.stars,
    ctx.playerId,
    ctx.player?.detection_range ?? 0,
    ctx.player?.ship_detection_range ?? 0
  );
}
