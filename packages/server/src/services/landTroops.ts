import {
  computeShipAttack,
  designHasTroopPods,
  hasExplicitAttackOrderAgainst,
  shipLoadedTroops,
} from '@mooo/shared';
import type { Planet, Ship, ShipComponent } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { enforceCombatTreaty, getArmedOpponentShipsAtStar } from './combatGuards.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { loadShipViewContext } from './shipView.js';
import { loadTreatyMap } from './treaties.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

function getOwnShipsInStarSystem(
  allShips: Ship[],
  planetsById: Map<number, Planet>,
  starId: number,
  playerId: number
): Ship[] {
  return allShips.filter((s) => {
    if (s.owner_id !== playerId) return false;
    if (s.location_type === 'star') return s.location_id === starId;
    if (s.location_type === 'planet') return planetsById.get(s.location_id)?.star_id === starId;
    return false;
  });
}

export async function landTroops(
  currentPlayer: number,
  shipIds: number[],
  destPlanetId: number,
  ignoreTreaty?: boolean
): Promise<ServiceResult<{ ship_ids: number[] }>> {
  const planet = await PlanetsRepo.getById(destPlanetId);
  if (!planet) return fail(400, 'Planet not found');
  if (planet.owner_id === null) return fail(400, 'Planet is unowned');
  if (planet.owner_id === currentPlayer) return fail(400, 'Cannot invade own planet');
  const defenderId = planet.owner_id;

  const treatyCheck = await enforceCombatTreaty(currentPlayer, defenderId, ignoreTreaty, 'invade');
  if (!treatyCheck.ok) return treatyCheck;

  const [config, view, treatyMap] = await Promise.all([
    loadConfigSnapshot(),
    loadShipViewContext(),
    loadTreatyMap(),
  ]);
  const componentConfigs: ShipComponent[] = config.componentConfigs;
  const blockingShips = getArmedOpponentShipsAtStar(
    view.ships,
    view.designsById,
    componentConfigs,
    planet,
    currentPlayer,
    treatyMap
  );
  if (blockingShips.length > 0) {
    const attackerShips = getOwnShipsInStarSystem(
      view.ships,
      view.planetsById,
      planet.star_id,
      currentPlayer
    );
    const hasArmedAt = (locationType: 'star' | 'planet', locationId: number): boolean =>
      attackerShips.some((s) => {
        if (s.location_type !== locationType || s.location_id !== locationId) return false;
        const design = view.designsById.get(s.design_id);
        return design != null && computeShipAttack(design.components, componentConfigs) > 0;
      });
    const hasOrderAt = (
      locationType: 'star' | 'planet',
      locationId: number,
      ownerId: number
    ): boolean =>
      hasExplicitAttackOrderAgainst(
        attackerShips.filter(
          (s) => s.location_type === locationType && s.location_id === locationId
        ),
        ownerId
      );
    const hasOwnPDAtStar = [...view.planetsById.values()].some(
      (p) => p.star_id === planet.star_id && p.owner_id === currentPlayer && (p.defense ?? 0) > 0
    );
    const opponentsWillBeEngaged = blockingShips.every((blocker) => {
      if (blocker.location_type === 'star') {
        return (
          hasOrderAt('star', blocker.location_id, blocker.owner_id) &&
          (hasArmedAt('star', blocker.location_id) || hasOwnPDAtStar)
        );
      }
      return (
        hasOrderAt('planet', blocker.location_id, blocker.owner_id) &&
        hasArmedAt('planet', blocker.location_id)
      );
    });
    if (!opponentsWillBeEngaged) {
      return fail(400, 'Cannot invade - enemy combat ships are present at this star system');
    }
  }

  const selectedShips: Ship[] = [];
  for (const shipId of shipIds) {
    const ship = view.ships.find((s) => s.id === shipId);
    if (!ship) return fail(400, `No valid troop ships could be moved: Ship ${shipId} not found`);
    if (ship.owner_id !== currentPlayer) {
      return fail(
        403,
        `No valid troop ships could be moved: Ship ${shipId} does not belong to player ${currentPlayer}`
      );
    }
    if (ship.location_type === 'transit') {
      return fail(
        400,
        `No valid troop ships could be moved: Ship ${shipId} is in transit and cannot land troops`
      );
    }
    const design = view.designsById.get(ship.design_id);
    if (!design || !designHasTroopPods(design)) {
      return fail(
        400,
        `No valid troop ships could be moved: Ship ${shipId} does not carry troop pods`
      );
    }
    if (shipLoadedTroops({ ...ship, design }, componentConfigs) <= 0) {
      return fail(400, `No valid troop ships could be moved: Ship ${shipId} is empty`);
    }
    selectedShips.push(ship);
  }

  const movedIds = selectedShips.map((ship) => ship.id);
  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    for (const ship of selectedShips) {
      await ShipsRepo.unassignFleet(ship.id);
      await ShipsRepo.update({
        ...ship,
        fleet_id: null,
        location_type: 'planet',
        location_id: destPlanetId,
      });
    }
  });

  return ok({ ship_ids: movedIds });
}
