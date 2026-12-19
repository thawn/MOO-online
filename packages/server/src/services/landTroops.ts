import { designHasTroopPods, shipLoadedTroops } from '@mooo/shared';
import type { Ship, ShipComponent } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { hasArmedDefenderAtStar } from './combatGuards.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { loadShipViewContext } from './shipView.js';
import { enforceCombatTreaty } from './combatGuards.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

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

  const treatyCheck = await enforceCombatTreaty(
    currentPlayer,
    planet.owner_id,
    ignoreTreaty,
    'invade'
  );
  if (!treatyCheck.ok) return treatyCheck;

  const [config, view] = await Promise.all([loadConfigSnapshot(), loadShipViewContext()]);
  const componentConfigs: ShipComponent[] = config.componentConfigs;
  if (
    hasArmedDefenderAtStar(view.ships, view.designsById, componentConfigs, planet, planet.owner_id)
  ) {
    return fail(400, 'Cannot invade - enemy combat ships are present at this star system');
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
