import { autoFleetName } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function combineShips(
  currentPlayer: number,
  shipIds: number[]
): Promise<ServiceResult<{ fleet_id: number }>> {
  const ships = await Promise.all(shipIds.map((id) => ShipsRepo.getById(id)));
  if (ships.some((s) => !s)) return fail(404, 'One or more ships not found');
  if (ships.some((s) => s?.owner_id !== currentPlayer)) {
    return fail(403, 'All ships must belong to the current player');
  }

  const fleet = await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    const fleetCount = await FleetsRepo.countByOwner(currentPlayer);
    const created = await FleetsRepo.insert(currentPlayer, autoFleetName(fleetCount));
    await ShipsRepo.assignFleet(shipIds, created.id);
    return created;
  });

  return ok({ fleet_id: fleet.id });
}

export async function mergeFleets(
  currentPlayer: number,
  sourceFleetId: number,
  targetFleetId: number
): Promise<ServiceResult<undefined>> {
  if (sourceFleetId === targetFleetId) return fail(400, 'Cannot merge a fleet into itself');

  const sourceFleet = await FleetsRepo.getById(sourceFleetId);
  if (!sourceFleet) return fail(404, 'Source fleet not found');
  if (sourceFleet.owner_id !== currentPlayer) {
    return fail(403, 'Only fleet owner can merge it');
  }

  const targetFleet = await FleetsRepo.getById(targetFleetId);
  if (!targetFleet) return fail(404, 'Target fleet not found');
  if (targetFleet.owner_id !== currentPlayer) {
    return fail(403, 'Only fleet owner can merge into it');
  }

  const sourceShips = await ShipsRepo.getByFleetId(sourceFleetId);
  if (sourceShips.length === 0) return fail(400, 'Source fleet has no ships to merge');

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    await ShipsRepo.assignFleet(
      sourceShips.map((s) => s.id),
      targetFleetId
    );
    await FleetsRepo.deleteById(sourceFleetId);
  });

  return ok();
}

export async function disbandFleet(
  currentPlayer: number,
  fleetId: number
): Promise<ServiceResult<undefined>> {
  const fleet = await FleetsRepo.getById(fleetId);
  if (!fleet) return fail(404, 'Fleet not found');
  if (fleet.owner_id !== currentPlayer) {
    return fail(403, 'Fleet does not belong to the current player');
  }

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    await ShipsRepo.unassignFleetMany(fleetId);
    await FleetsRepo.deleteById(fleetId);
  });
  return ok();
}

export async function assignToFleet(
  currentPlayer: number,
  shipIds: number[],
  fleetId: number
): Promise<ServiceResult<undefined>> {
  const fleet = await FleetsRepo.getById(fleetId);
  if (!fleet) return fail(404, 'Fleet not found');
  if (fleet.owner_id !== currentPlayer) return fail(403, 'Only fleet owner can modify it');

  const ships = await Promise.all(shipIds.map((id) => ShipsRepo.getById(id)));
  if (ships.some((s) => !s)) return fail(404, 'One or more ships not found');
  if (ships.some((s) => s?.owner_id !== currentPlayer)) {
    return fail(403, 'All ships must belong to the current player');
  }

  await ShipsRepo.assignFleet(shipIds, fleetId);
  return ok();
}

export async function cancelOrbit(
  currentPlayer: number,
  shipId: number
): Promise<ServiceResult<undefined>> {
  const ship = await ShipsRepo.getById(shipId);
  if (!ship) return fail(404, `Ship ${shipId} not found`);
  if (ship.owner_id !== currentPlayer) {
    return fail(403, `Ship ${shipId} does not belong to player ${currentPlayer}`);
  }
  if (ship.location_type !== 'planet') {
    return fail(400, `Ship ${shipId} is not orbiting a planet`);
  }

  const planet = await PlanetsRepo.getById(ship.location_id);
  if (!planet) return fail(400, `Planet ${ship.location_id} not found`);

  await ShipsRepo.update({
    ...ship,
    location_type: 'star',
    location_id: planet.star_id,
  });
  return ok();
}

export async function cancelShipTransit(
  currentPlayer: number,
  shipId: number
): Promise<ServiceResult<undefined>> {
  const ship = await ShipsRepo.getById(shipId);
  if (!ship) return fail(404, `Ship ${shipId} not found`);
  if (ship.owner_id !== currentPlayer) {
    return fail(403, `Ship ${shipId} does not belong to player ${currentPlayer}`);
  }
  const player = await PlayersRepo.getById(currentPlayer);
  if (!player || player.can_redirect_ships !== 1) {
    return fail(403, 'Remote Redirect technology required to cancel transit');
  }
  if (ship.location_type !== 'transit') {
    return fail(400, `Ship ${shipId} is not in transit`);
  }

  await ShipsRepo.update({
    ...ship,
    location_type: 'star',
    dest_star_id: null,
    transit_progress: 0,
  });
  return ok();
}

export async function cancelDispatchedShip(
  currentPlayer: number,
  shipId: number
): Promise<ServiceResult<undefined>> {
  const deleted = await ShipsRepo.cancelDispatched(shipId, currentPlayer);
  if (deleted) return ok();

  const ship = await ShipsRepo.getById(shipId);
  if (!ship) return fail(404, `Ship ${shipId} not found`);
  if (ship.owner_id !== currentPlayer) {
    return fail(403, `Ship ${shipId} does not belong to player ${currentPlayer}`);
  }
  return fail(400, `Ship ${shipId} cannot be cancelled (not dispatched this turn)`);
}

export async function removeFromFleet(
  currentPlayer: number,
  shipId: number
): Promise<ServiceResult<undefined>> {
  const ship = await ShipsRepo.getById(shipId);
  if (!ship) return fail(404, 'Ship not found');
  if (ship.owner_id !== currentPlayer) {
    return fail(403, 'Ship does not belong to the current player');
  }
  if (ship.fleet_id == null) return fail(400, 'Ship is not in a fleet');

  await ShipsRepo.unassignFleet(shipId);
  return ok();
}

export async function fleetRename(
  currentPlayer: number,
  fleetId: number,
  name: string
): Promise<ServiceResult<undefined>> {
  const fleet = await FleetsRepo.getById(fleetId);
  if (!fleet) return fail(404, 'Fleet not found');
  if (fleet.owner_id !== currentPlayer) {
    return fail(403, 'Fleet does not belong to the current player');
  }
  await FleetsRepo.update({ ...fleet, name: name.trim() });
  return ok();
}
