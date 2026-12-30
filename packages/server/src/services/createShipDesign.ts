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
  components: string[]
): Promise<ServiceResult<{ design: ShipDesign }>> {
  if (!name || name.trim() === '') return fail(400, 'Design name is required');
  if (!hullSize) return fail(400, 'hull_size is required');
  if (!Array.isArray(components)) return fail(400, 'components must be an array');

  const [hullConfigs, componentConfigs] = await Promise.all([
    GameConfigRepo.getHullSizes(),
    GameConfigRepo.getShipComponents(),
  ]);
  const validation = validateShipDesign(hullSize, components, hullConfigs, componentConfigs);
  if (!validation.valid) return fail(400, `Invalid ship design: ${validation.errors.join(', ')}`);

  const trimmedName = name.trim();
  const [existing, defaults] = await Promise.all([
    ShipDesignsRepo.getAll(),
    ShipDesignsRepo.getDefaultDesigns(),
  ]);
  const lowerName = trimmedName.toLowerCase();
  if (
    existing.some((d) => d.name.toLowerCase() === lowerName) ||
    defaults.some((d) => d.name.toLowerCase() === lowerName)
  ) {
    return fail(409, 'A design with this name already exists');
  }
  const design = await ShipDesignsRepo.create(trimmedName, hullSize, components, playerId);
  return ok({ design });
}

export async function deleteShipDesign(
  playerId: number,
  designId: number
): Promise<ServiceResult<{ design_id: number }>> {
  const design = await ShipDesignsRepo.getById(designId);
  if (!design) return fail(404, 'Design not found or cannot be deleted');
  if (design.owner_id !== playerId) {
    return fail(404, 'Design not found or cannot be deleted');
  }
  await ShipDesignsRepo.deleteById(designId, playerId);
  return ok({ design_id: designId });
}
