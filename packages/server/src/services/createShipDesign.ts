import { validateShipDesign } from '@mooo/shared';
import type { ShipDesign } from '@mooo/shared';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

export async function createShipDesign(
  playerId: number,
  name: string,
  hullSize: string,
  components: string[],
): Promise<ServiceResult<{ design: ShipDesign }>> {
  if (!name || name.trim() === '') return fail(400, 'Design name is required');
  if (!hullSize) return fail(400, 'hull_size is required');
  if (!Array.isArray(components)) return fail(400, 'components must be an array');

  const [hullConfigs, componentConfigs] = await Promise.all([
    GameConfigRepo.getHullSizes(),
    GameConfigRepo.getShipComponents(),
  ]);
  const validation = validateShipDesign(hullSize, components, hullConfigs, componentConfigs);
  if (!validation.valid)
    return fail(400, `Invalid ship design: ${validation.errors.join(', ')}`);

  const design = await ShipDesignsRepo.create(name.trim(), hullSize, components, playerId);
  return ok({ design });
}
