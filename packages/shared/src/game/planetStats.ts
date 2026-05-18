import type { Planet, PlanetStats } from '../types/planet.js';
import type { Player } from '../types/player.js';

export type PlanetSpecialAppliedTo = 'industry' | 'research' | 'pop_growth';

export interface PlanetSpecialBonus {
  special: string;
  bonus_factor: number;
  applied_to: PlanetSpecialAppliedTo;
}

const APPLIED_TO_LABEL: Record<PlanetSpecialAppliedTo, string> = {
  industry:   'Industry',
  research:   'Research',
  pop_growth: 'Pop. growth',
};

/**
 * Build a human-readable description of a planet special bonus.
 *
 * @param bonus - The planet special bonus record.
 * @returns A short description string, e.g. "Industry ×2" or "Pop. growth ×0.5".
 */
export function planetSpecialDescription(bonus: PlanetSpecialBonus): string {
  const label = APPLIED_TO_LABEL[bonus.applied_to] ?? bonus.applied_to;
  return `${label} ×${bonus.bonus_factor}`;
}

/**
 * Calculate the current stats for a planet.
 * Pure function — no DB access, no side effects.
 * Replaces PHP Planets::calculate_planet_stats() and the stored stats JSON column.
 */
export function calculatePlanetStats(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
): PlanetStats {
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

  const specialsMap = Object.fromEntries(
    planetSpecials.map((s) => [s.special, { bonus_factor: s.bonus_factor, applied_to: s.applied_to }]),
  ) as Record<string, { bonus_factor: number; applied_to: PlanetSpecialAppliedTo }>;

  // Apply special resource modifiers
  const specials = planet.special.split(',').map((s) => s.trim());
  for (const special of specials) {
    const def = specialsMap[special];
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
