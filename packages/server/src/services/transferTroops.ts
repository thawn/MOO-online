import {
  designIsInterstellarTroopShip,
  designIsRegularTroopTransport,
  shipLoadedTroops,
  shipTroopCapacity,
} from '@mooo/shared';
import type { Ship, ShipComponent, ShipDesign } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { loadShipViewContext, resolveShipStarId } from './shipView.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export interface TransferTroopsResult {
  target_ship_id: number;
  troops_loaded: number;
  consumed_donor_ids: number[];
}

export async function transferTroops(
  currentPlayer: number,
  targetShipId: number,
  donorShipIds: number[]
): Promise<ServiceResult<TransferTroopsResult>> {
  if (!Array.isArray(donorShipIds) || donorShipIds.length === 0) {
    return fail(400, 'donor_ship_ids must be a non-empty array');
  }
  if (new Set(donorShipIds).size !== donorShipIds.length) {
    return fail(400, 'donor_ship_ids must not contain duplicates');
  }
  if (donorShipIds.includes(targetShipId)) {
    return fail(400, 'Target ship cannot also be a donor');
  }

  const [config, view] = await Promise.all([loadConfigSnapshot(), loadShipViewContext()]);
  const componentConfigs: ShipComponent[] = config.componentConfigs;

  const target = view.ships.find((s) => s.id === targetShipId);
  if (!target) return fail(404, `Ship ${targetShipId} not found`);
  if (target.owner_id !== currentPlayer) {
    return fail(403, `Ship ${targetShipId} does not belong to player ${currentPlayer}`);
  }
  if (target.location_type === 'transit') {
    return fail(400, `Ship ${targetShipId} is in transit and cannot load troops`);
  }

  const targetDesign: ShipDesign | undefined = view.designsById.get(target.design_id);
  if (!targetDesign || !designIsInterstellarTroopShip(targetDesign)) {
    return fail(
      400,
      `Ship ${targetShipId} is not an interstellar troop ship (troop pods + FTL drive required)`
    );
  }

  const targetWithDesign: Ship = { ...target, design: targetDesign };
  const capacity = shipTroopCapacity(targetWithDesign, componentConfigs);
  const currentLoaded = shipLoadedTroops(targetWithDesign, componentConfigs);
  if (currentLoaded >= capacity) {
    return fail(400, `Ship ${targetShipId} is already full`);
  }

  const targetStarId = resolveShipStarId(target, view.planetsById);
  if (targetStarId == null) {
    return fail(400, `Ship ${targetShipId} is not at a star system`);
  }

  const donors: Array<{ ship: Ship; design: ShipDesign; loaded: number }> = [];
  for (const donorId of donorShipIds) {
    const donor = view.ships.find((s) => s.id === donorId);
    if (!donor) return fail(404, `Ship ${donorId} not found`);
    if (donor.owner_id !== currentPlayer) {
      return fail(403, `Ship ${donorId} does not belong to player ${currentPlayer}`);
    }
    if (donor.location_type === 'transit') {
      return fail(400, `Ship ${donorId} is in transit and cannot transfer troops`);
    }
    const donorStarId = resolveShipStarId(donor, view.planetsById);
    if (donorStarId !== targetStarId) {
      return fail(400, `Ship ${donorId} is not at the same star system as Ship ${targetShipId}`);
    }
    const donorDesign = view.designsById.get(donor.design_id);
    if (!donorDesign || !designIsRegularTroopTransport(donorDesign)) {
      return fail(
        400,
        `Ship ${donorId} is not a regular in-system troop transport (troop pods without FTL drive)`
      );
    }
    const loaded = shipLoadedTroops({ ...donor, design: donorDesign }, componentConfigs);
    if (loaded <= 0) {
      return fail(400, `Ship ${donorId} is empty and cannot donate troops`);
    }
    donors.push({ ship: donor, design: donorDesign, loaded });
  }

  let remaining = capacity - currentLoaded;
  let targetLoaded = currentLoaded;
  const consumedDonorIds: number[] = [];

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    for (const donor of donors) {
      if (remaining <= 0) break;
      const transfer = Math.min(donor.loaded, remaining);
      if (transfer <= 0) continue;
      const donorRemaining = donor.loaded - transfer;
      targetLoaded += transfer;
      remaining -= transfer;

      if (donorRemaining <= 0) {
        if (donor.ship.fleet_id != null) {
          await ShipsRepo.unassignFleet(donor.ship.id);
        }
        await ShipsRepo.deleteById(donor.ship.id);
        consumedDonorIds.push(donor.ship.id);
      } else {
        await ShipsRepo.updateColumn(donor.ship.id, 'troops', donorRemaining);
      }
    }

    await ShipsRepo.updateColumn(target.id, 'troops', targetLoaded);
  });

  return ok({
    target_ship_id: target.id,
    troops_loaded: targetLoaded - currentLoaded,
    consumed_donor_ids: consumedDonorIds,
  });
}
