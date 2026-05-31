import { ensureSliderSum, validateSliderValue } from '@mooo/shared';
import type { Sliders } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

/**
 * Set all five resource sliders on a planet the player owns.
 * All five values must be provided and must sum to 100.
 */
export async function setPlanetSliders(
  playerId: number,
  planetId: number,
  sliders: Sliders,
): Promise<ServiceResult> {
  const planet = await PlanetsRepo.getById(planetId);
  if (!planet) return fail(404, `Planet ${planetId} not found`);
  if (planet.owner_id !== playerId)
    return fail(403, `Planet ${planetId} does not belong to player ${playerId}`);

  for (const [key, value] of Object.entries(sliders) as [keyof Sliders, number][]) {
    const err = validateSliderValue(key, value);
    if (err) return fail(400, err);
  }

  try {
    ensureSliderSum(sliders);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid slider allocation';
    return fail(400, `Slider values for planet ${planetId} are invalid: ${message}`);
  }

  await PlanetsRepo.update({
    ...planet,
    shipResources: sliders.shipResources,
    defenseResources: sliders.defenseResources,
    industryResources: sliders.industryResources,
    ecoResources: sliders.ecoResources,
    researchResources: sliders.researchResources,
  });

  return ok();
}
