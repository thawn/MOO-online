import type { PlanetWithStats, Ship } from '@mooo/shared';
import { computeFleetTroops } from '@mooo/shared';
import {
  computeColonyPodShipsAtStar,
  computeColonyShipAtStar,
  computeEnemyCombatPlanetIds,
  computeTroopPodShipsAtStar,
} from '../lookups.js';
import { computeIsColonizable } from '../economy.js';
import type { GameViewContext } from './gameContext.js';

export interface SelectionView {
  colonyShipAtStar: Ship | null;
  colonyPodShipsAtStar: Ship[];
  troopPodShipsAtStar: Ship[];
  troopPodShipsOnSelectedPlanet: Ship[];
  troopPodShipsNotOnSelectedPlanet: Ship[];
  selectedStarTroopCount: number;
  enemyCombatPlanetIds: Set<number>;
  isColonizable: boolean;
}

export function selectSelectionView(
  ctx: GameViewContext,
  selectedStar: number | null,
  selectedPlanet: PlanetWithStats | null
): SelectionView {
  const colonyShipAtStar = computeColonyShipAtStar(
    selectedStar,
    ctx.ownedPlanets,
    ctx.exploredPlanets,
    ctx.ownShips
  );
  const colonyPodShipsAtStar = computeColonyPodShipsAtStar(
    selectedStar,
    ctx.ownedPlanets,
    ctx.exploredPlanets,
    ctx.ownShips,
    ctx.config.shipDesigns,
    ctx.config.shipComponents
  );
  const troopPodShipsAtStar = computeTroopPodShipsAtStar(
    selectedStar,
    ctx.ownedPlanets,
    ctx.exploredPlanets,
    ctx.ownShips,
    ctx.config.shipDesigns
  );
  const troopPodShipsOnSelectedPlanet =
    selectedPlanet === null
      ? []
      : troopPodShipsAtStar.filter(
          (ship) =>
            ship.location_type === 'planet' &&
            ship.location_id === selectedPlanet.id &&
            (ship.troops == null || ship.troops > 0)
        );
  const troopPodShipsNotOnSelectedPlanet =
    selectedPlanet === null
      ? []
      : troopPodShipsAtStar.filter(
          (ship) => ship.location_type !== 'planet' && (ship.troops == null || ship.troops > 0)
        );
  const selectedStarTroopCount = computeFleetTroops(troopPodShipsAtStar, ctx.config.shipComponents);
  const enemyCombatPlanetIds = computeEnemyCombatPlanetIds(
    ctx.ownedPlanets,
    ctx.exploredPlanets,
    ctx.detectedShips,
    ctx.config.shipComponents,
    ctx.ownShips,
    ctx.playerId,
    ctx.diplomaticStates
  );

  return {
    colonyShipAtStar,
    colonyPodShipsAtStar,
    troopPodShipsAtStar,
    troopPodShipsOnSelectedPlanet,
    troopPodShipsNotOnSelectedPlanet,
    selectedStarTroopCount,
    enemyCombatPlanetIds,
    isColonizable: computeIsColonizable(selectedPlanet, ctx.player),
  };
}
