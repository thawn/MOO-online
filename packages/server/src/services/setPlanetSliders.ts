import {
  ensureSliderSum,
  normalizeSliderValue,
  validateSliderValue,
  SLIDER_KEYS,
} from '@mooo/shared';
import type { SliderKey, Sliders } from '@mooo/shared';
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
  focus?: string
): Promise<ServiceResult> {
  const planet = await PlanetsRepo.getById(planetId);
  if (!planet) return fail(404, `Planet ${planetId} not found`);
  if (planet.owner_id !== playerId)
    return fail(403, `Planet ${planetId} does not belong to player ${playerId}`);

  const normalized: Sliders = {
    shipResources: normalizeSliderValue(sliders.shipResources),
    defenseResources: normalizeSliderValue(sliders.defenseResources),
    industryResources: normalizeSliderValue(sliders.industryResources),
    ecoResources: normalizeSliderValue(sliders.ecoResources),
    researchResources: normalizeSliderValue(sliders.researchResources),
  };

  for (const [key, value] of Object.entries(normalized) as [keyof Sliders, number][]) {
    const err = validateSliderValue(key, value);
    if (err) return fail(400, err);
  }

  try {
    ensureSliderSum(normalized);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid slider allocation';
    return fail(400, `Slider values for planet ${planetId} are invalid: ${message}`);
  }

  if (focus !== undefined && !SLIDER_KEYS.includes(focus as SliderKey)) {
    return fail(400, `Invalid focus slider "${focus}" for planet ${planetId}`);
  }

  await PlanetsRepo.update({
    ...planet,
    shipResources: normalized.shipResources,
    defenseResources: normalized.defenseResources,
    industryResources: normalized.industryResources,
    ecoResources: normalized.ecoResources,
    researchResources: normalized.researchResources,
    focus: focus ?? planet.focus,
  });

  return ok();
}
