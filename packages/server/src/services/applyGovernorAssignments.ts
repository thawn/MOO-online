import {
  computeTechBonuses,
  planetTerraformingParams,
  resolveEffectivePlanetAllocation,
  type EffectivePlanetAllocation,
  type Planet,
  type Player,
  type Star,
} from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { loadConfigSnapshot } from './configSnapshot.js';

function slidersEqual(a: Planet, b: Planet): boolean {
  return (
    a.focus === b.focus &&
    a.shipResources === b.shipResources &&
    a.defenseResources === b.defenseResources &&
    a.industryResources === b.industryResources &&
    a.ecoResources === b.ecoResources &&
    a.researchResources === b.researchResources
  );
}

interface GovernorContext {
  player: Player;
  planets: Planet[];
  starsById: Map<number, Star>;
  config: Awaited<ReturnType<typeof loadConfigSnapshot>>;
  techBonuses: Record<string, number>;
  populationFactors: Record<string, number>;
}

async function loadGovernorContext(playerId: number): Promise<GovernorContext | null> {
  const [player, planets, stars, config] = await Promise.all([
    PlayersRepo.getById(playerId),
    PlanetsRepo.getByOwner(playerId),
    StarsRepo.getAll(),
    loadConfigSnapshot(),
  ]);
  if (!player || planets.length === 0) return null;

  const techIds = await PlayerTechsRepo.getPlayerTechs(playerId);
  const techBonuses = computeTechBonuses(
    config.allTechs.filter((tech) => techIds.includes(tech.id))
  );
  return {
    player,
    planets,
    starsById: new Map(stars.map((star) => [star.id, star])),
    config,
    techBonuses,
    populationFactors: Object.fromEntries(
      config.planetEnvironments.map((env) => [env.environment, env.population_factor])
    ),
  };
}

function allocationForPlanet(
  context: GovernorContext,
  planet: Planet,
  manual?: EffectivePlanetAllocation
): EffectivePlanetAllocation {
  const star = context.starsById.get(planet.star_id);
  const terraforming = planetTerraformingParams(
    planet,
    context.player,
    context.populationFactors,
    context.config.planetSizes
  );
  return resolveEffectivePlanetAllocation(
    planet,
    context.player,
    context.config.planetSpecials,
    context.techBonuses,
    star,
    terraforming,
    manual?.governed ? { sliders: manual.sliders, focus: manual.focus } : undefined
  );
}

/**
 * Snapshot the allocations currently in effect for a player's planets. Used
 * before a governor is removed so the visible governor allocation can become
 * the persisted manual allocation.
 */
export async function captureEffectivePlanetAllocations(
  playerId: number
): Promise<Map<number, EffectivePlanetAllocation>> {
  const context = await loadGovernorContext(playerId);
  const allocations = new Map<number, EffectivePlanetAllocation>();
  if (!context) return allocations;
  for (const planet of context.planets) {
    allocations.set(planet.id, allocationForPlanet(context, planet));
  }
  return allocations;
}

/**
 * Recompute and persist governor-controlled sliders for all planets owned by a
 * player. Used immediately after governor/focus assignments change so game
 * state outputs update before the next turn.
 */
export async function applyGovernorAssignments(
  playerId: number,
  frozenAllocations?: Map<number, EffectivePlanetAllocation>
): Promise<number> {
  const context = await loadGovernorContext(playerId);
  if (!context) return 0;
  const changed: Planet[] = [];

  for (const planet of context.planets) {
    const frozen = frozenAllocations?.get(planet.id);
    const allocation = allocationForPlanet(context, planet, frozen);
    const updated: Planet = {
      ...planet,
      ...allocation.sliders,
      focus: allocation.focus,
    };
    if (!slidersEqual(planet, updated)) changed.push(updated);
  }

  if (changed.length > 0) await PlanetsRepo.updateMany(changed);
  return changed.length;
}
