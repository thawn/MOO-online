import {
  calculatePlanetStats,
  planetTerraformingParams,
  resolveEffectivePlanetAllocation,
} from '@mooo/shared';
import type {
  Planet,
  PlanetEnvironmentConfig,
  PlanetSizeConfig,
  PlanetSpecialBonus,
  PlanetWithStats,
  Player,
  Star,
} from '@mooo/shared';

export interface PlanetProjectionConfig {
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>;
  planetEnvironments: ReadonlyArray<PlanetEnvironmentConfig>;
  planetSizes: ReadonlyArray<PlanetSizeConfig>;
}

export function buildPopulationFactors(config: PlanetProjectionConfig): Record<string, number> {
  return Object.fromEntries(
    config.planetEnvironments.map((env) => [env.environment, env.population_factor])
  );
}

/** Resolve a stored planet's effective allocation (including governors/pending input). */
export function resolveEffectivePlanet(
  planet: Planet,
  player: Player,
  config: PlanetProjectionConfig,
  techBonuses: Record<string, number>,
  star: Star | undefined,
  populationFactors: Record<string, number>
): Planet {
  const terraforming = planetTerraformingParams(
    planet,
    player,
    populationFactors,
    config.planetSizes
  );
  const allocation = resolveEffectivePlanetAllocation(
    planet,
    player,
    config.planetSpecials,
    techBonuses,
    star,
    terraforming
  );
  return { ...planet, ...allocation.sliders, focus: allocation.focus };
}

export function projectOwnedPlanets(
  planets: Planet[],
  player: Player,
  config: PlanetProjectionConfig,
  techBonuses: Record<string, number>,
  starsById: Map<number, Star>
): Planet[] {
  const populationFactors = buildPopulationFactors(config);
  return planets.map((planet) =>
    resolveEffectivePlanet(
      planet,
      player,
      config,
      techBonuses,
      starsById.get(planet.star_id),
      populationFactors
    )
  );
}

/**
 * Project every owned planet using its owner's effective allocation and tech
 * bonuses. Used by joint research so both base and partner outputs come from
 * the same projected planet set.
 */
export function projectPlanetsForPlayers(
  planets: Planet[],
  playersById: ReadonlyMap<number, Player>,
  techBonusesByPlayer: ReadonlyMap<number, Record<string, number>>,
  config: PlanetProjectionConfig,
  starsById: ReadonlyMap<number, Star>
): Planet[] {
  const populationFactors = buildPopulationFactors(config);
  return planets.map((planet) => {
    if (planet.owner_id == null) return planet;
    const owner = playersById.get(planet.owner_id);
    if (!owner) return planet;
    return resolveEffectivePlanet(
      planet,
      owner,
      config,
      techBonusesByPlayer.get(planet.owner_id) ?? {},
      starsById.get(planet.star_id),
      populationFactors
    );
  });
}

/** Attach calculated stats (with the player's tech bonuses) to a planet list. */
export function withPlanetStats(
  planets: Planet[],
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses: Record<string, number>
): Record<string, PlanetWithStats> {
  const result: Record<string, PlanetWithStats> = {};
  for (const planet of planets) {
    result[planet.id] = {
      ...planet,
      stats: calculatePlanetStats(planet, player, planetSpecials, techBonuses),
    };
  }
  return result;
}
