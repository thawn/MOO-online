import {
  SLIDER_KEYS,
  getPlanetSliders,
  planetTerraformingParams,
  resolveEffectivePlanetAllocation,
  type EffectivePlanetAllocation,
  type Planet,
  type PlanetEnvironmentConfig,
  type PlanetSizeConfig,
  type PlanetSpecialBonus,
  type Player,
  type SliderKey,
  type Sliders,
  type Star,
} from '@mooo/shared';

export type PlanetAllocationMap = Record<number, EffectivePlanetAllocation>;

export interface BuildEffectiveAllocationsParams {
  planets: Planet[];
  stars: Star[];
  player: Player;
  planetSpecials: PlanetSpecialBonus[];
  planetEnvironments: PlanetEnvironmentConfig[];
  planetSizes: PlanetSizeConfig[];
  techBonuses: Record<string, number>;
  livePlanetSliders: Record<number, Record<SliderKey, number>>;
  pendingPlanetUpdates: Record<string, Record<string, string | number>>;
}

function manualSlidersForPlanet(
  planet: Planet,
  live: Record<SliderKey, number> | undefined,
  queued: Record<string, string | number> | undefined
): Sliders | undefined {
  if (!live && !queued) return undefined;
  const sliders = getPlanetSliders(planet);
  if (queued) {
    for (const key of SLIDER_KEYS) {
      if (typeof queued[key] === 'number') sliders[key] = queued[key] as number;
    }
  }
  if (live) {
    for (const key of SLIDER_KEYS) {
      if (typeof live[key] === 'number') sliders[key] = live[key];
    }
  }
  return sliders;
}

/**
 * Resolve the allocation currently shown and simulated for each owned planet.
 * Manual pending edits act as overrides; an active governor takes precedence
 * over them and over persisted slider values.
 */
export function buildEffectivePlanetAllocations(
  params: BuildEffectiveAllocationsParams
): PlanetAllocationMap {
  const {
    planets,
    stars,
    player,
    planetSpecials,
    planetEnvironments,
    planetSizes,
    techBonuses,
    livePlanetSliders,
    pendingPlanetUpdates,
  } = params;
  const starsById = new Map(stars.map((star) => [star.id, star]));
  const populationFactors = Object.fromEntries(
    planetEnvironments.map((env) => [env.environment, env.population_factor])
  );
  const allocations: PlanetAllocationMap = {};
  for (const planet of planets) {
    const queued = pendingPlanetUpdates[String(planet.id)];
    const live = livePlanetSliders[planet.id];
    const manualSliders = manualSlidersForPlanet(planet, live, queued);
    const terraforming = planetTerraformingParams(planet, player, populationFactors, planetSizes);
    allocations[planet.id] = resolveEffectivePlanetAllocation(
      planet,
      player,
      planetSpecials,
      techBonuses,
      starsById.get(planet.star_id),
      terraforming,
      manualSliders || queued
        ? {
            sliders: manualSliders ?? getPlanetSliders(planet),
            focus: typeof queued?.focus === 'string' ? queued.focus : planet.focus,
          }
        : undefined
    );
  }
  return allocations;
}

export function slidersMapFromAllocations(
  allocations: PlanetAllocationMap
): Record<number, Record<SliderKey, number>> {
  return Object.fromEntries(
    Object.entries(allocations).map(([id, allocation]) => [Number(id), allocation.sliders])
  );
}

export function governedPlanetIdsFromAllocations(allocations: PlanetAllocationMap): Set<number> {
  return new Set(
    Object.entries(allocations)
      .filter(([, allocation]) => allocation.governed)
      .map(([id]) => Number(id))
  );
}
