import { applyGovernorToPlanet, computeTechBonuses, type Planet } from '@mooo/shared';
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

/**
 * Recompute and persist governor-controlled sliders for all planets owned by a
 * player. Used immediately after governor/focus assignments change so game
 * state outputs update before the next turn.
 */
export async function applyGovernorAssignments(playerId: number): Promise<number> {
  const [player, planets, stars, config] = await Promise.all([
    PlayersRepo.getById(playerId),
    PlanetsRepo.getByOwner(playerId),
    StarsRepo.getAll(),
    loadConfigSnapshot(),
  ]);
  if (!player || planets.length === 0) return 0;

  const techIds = await PlayerTechsRepo.getPlayerTechs(playerId);
  const techBonuses = computeTechBonuses(
    config.allTechs.filter((tech) => techIds.includes(tech.id))
  );
  const populationFactors = Object.fromEntries(
    config.planetEnvironments.map((env) => [env.environment, env.population_factor])
  );
  const starsById = new Map(stars.map((star) => [star.id, star]));
  const changed: Planet[] = [];

  for (const planet of planets) {
    const star = starsById.get(planet.star_id);
    const sizePopulation =
      config.planetSizes.find((size) => size.size === planet.size)?.population ?? 8;
    const terraforming = {
      terraformLevel: player.terraform_level,
      populationFactors,
      sizePopulation,
      terraformProgress: planet.terraform_progress ?? 0,
      terraformCount: planet.terraform_count ?? 0,
    };
    const updated = applyGovernorToPlanet(
      planet,
      player,
      config.planetSpecials,
      techBonuses,
      star,
      terraforming
    );
    if (!slidersEqual(planet, updated)) changed.push(updated);
  }

  if (changed.length > 0) await PlanetsRepo.updateMany(changed);
  return changed.length;
}
