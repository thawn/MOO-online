import type { Planet, PlanetStats } from '../types/planet.js';
import type { Player } from '../types/player.js';

/**
 * Planet specials data — mirrors the planet_specials DB table.
 * Keyed by special name; contains the bonus_factor and the attribute it applies to.
 */
const PLANET_SPECIALS: Record<
  string,
  { bonus_factor: number; applied_to: 'industry' | 'research' | 'pop_growth' }
> = {
  'ultra-poor': { bonus_factor: 0.33, applied_to: 'industry' },
  poor:         { bonus_factor: 0.66, applied_to: 'industry' },
  rich:         { bonus_factor: 2,    applied_to: 'industry' },
  'ultra-rich': { bonus_factor: 3,    applied_to: 'industry' },
  artifacts:    { bonus_factor: 2,    applied_to: 'research' },
  orion:        { bonus_factor: 4,    applied_to: 'research' },
  hostile:      { bonus_factor: 0.5,  applied_to: 'pop_growth' },
  fertile:      { bonus_factor: 1.5,  applied_to: 'pop_growth' },
  gaia:         { bonus_factor: 2,    applied_to: 'pop_growth' },
};

/**
 * Calculate the current stats for a planet.
 * Pure function — no DB access, no side effects.
 * Replaces PHP Planets::calculate_planet_stats() and the stored stats JSON column.
 */
export function calculatePlanetStats(planet: Planet, player: Player): PlanetStats {
  const useable_industry = Math.min(
    planet.industry,
    player.industry_per_capita * planet.population,
  );
  const max_industry = planet.max_pop * player.industry_per_capita;
  const current_gdp = planet.population * 10 + useable_industry;
  const clean_eco_cost = useable_industry * player.waste * player.waste_cost;

  const bonus = {
    industry:   player.gdp,
    research:   player.research,
    pop_growth: player.pop_growth,
  };

  // Apply special resource modifiers
  const specials = planet.special.split(',').map((s) => s.trim());
  for (const special of specials) {
    const def = PLANET_SPECIALS[special];
    if (def) {
      bonus[def.applied_to] *= def.bonus_factor;
    }
  }

  return { useable_industry, max_industry, current_gdp, clean_eco_cost, bonus };
}

/**
 * Returns the minimum eco slider percentage (0–100) required to avoid
 * accumulating pollution this turn.  Returns 0 when current_gdp is 0.
 */
export function computeMinEcoPct(stats: PlanetStats): number {
  if (stats.current_gdp <= 0) return 0;
  return (stats.clean_eco_cost / stats.current_gdp) * 100;
}
