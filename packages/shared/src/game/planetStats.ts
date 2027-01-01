import type { Planet, PlanetStats } from '../types/planet.js';
import type { Player } from '../types/player.js';
import { ENVIRONMENT_TIERS, MIN_POPULATION } from '../config/generatedConstants.js';

export type PlanetSpecialAppliedTo = 'gdp' | 'research' | 'pop_growth';

export type MultiplyTechTarget =
  | 'research'
  | 'defense_cost'
  | 'troop_attack'
  | 'pop_growth'
  | 'waste'
  | 'waste_cost'
  | 'additional_pop_cost'
  | 'colony_multiplier';

/**
 * Look up a tech-derived multiplier for a player column. This is the single
 * reader for `computeTechBonuses()` output; multiply effects are never
 * persisted into base player columns.
 */
export function getTechBonus(
  techBonuses: Readonly<Record<string, number>> | undefined,
  column: string
): number {
  return techBonuses?.[column] ?? 1;
}

/**
 * Return a player stat with its multiply tech factor applied exactly once.
 */
export function effectivePlayerStat(
  player: Pick<Player, MultiplyTechTarget>,
  column: MultiplyTechTarget,
  techBonuses?: Readonly<Record<string, number>>
): number {
  return player[column] * getTechBonus(techBonuses, column);
}

export interface PlanetSpecialBonus {
  special: string;
  bonus_factor: number;
  applied_to: PlanetSpecialAppliedTo;
  description: string;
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
  techBonuses?: Record<string, number>
): PlanetStats {
  const techBonus = (col: string) => getTechBonus(techBonuses, col);

  const useable_industry = Math.min(
    planet.industry,
    player.industry_per_capita * techBonus('industry_per_capita') * planet.population
  );
  const max_industry =
    planet.max_pop * (player.industry_per_capita * techBonus('industry_per_capita'));
  const raw_gdp = planet.population * 10 + useable_industry;
  const clean_eco_cost =
    ENVIRONMENT_TIERS[planet.environment] === 'harsh'
      ? 0
      : useable_industry *
        (player.waste * techBonus('waste')) *
        (player.waste_cost * techBonus('waste_cost'));

  const bonus = {
    gdp: player.gdp * techBonus('gdp'),
    research: player.research * techBonus('research'),
    pop_growth: player.pop_growth * techBonus('pop_growth'),
  };

  const specialsMap = Object.fromEntries(
    planetSpecials.map((s) => [
      s.special,
      { bonus_factor: s.bonus_factor, applied_to: s.applied_to },
    ])
  ) as Record<string, { bonus_factor: number; applied_to: PlanetSpecialAppliedTo }>;

  // Apply special resource modifiers
  const specials = planet.special.split(',').map((s) => s.trim());
  for (const special of specials) {
    const def = specialsMap[special];
    if (def) {
      bonus[def.applied_to] *= def.bonus_factor;
    }
  }

  const current_gdp = raw_gdp * bonus.gdp;
  return { useable_industry, max_industry, current_gdp, clean_eco_cost, bonus };
}

/**
 * Calculate the research output for a single planet this turn.
 * Research scales by population and research_per_capita (not by GDP/industry).
 *
 * Formula:
 *   researchOutput = (researchResources / 100) * population * effectiveResearchPerCapita * bonus.research
 *
 * This is the single source of truth for research output computation. Both the
 * turn simulation (applyTurnToPlanet) and the game state response display use this.
 */
export function calculateResearchOutput(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>
): number {
  const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
  const effectiveResearchPerCapita =
    player.research_per_capita * getTechBonus(techBonuses, 'research_per_capita');
  return (
    (planet.researchResources / 100) *
    planet.population *
    effectiveResearchPerCapita *
    stats.bonus.research
  );
}

export type JointResearchFactorLookup =
  ReadonlyMap<number, number> | Readonly<Record<string, number>>;

export interface EmpireResearchBreakdown {
  base: number;
  joint: number;
  total: number;
}

/**
 * Compute an empire's per-turn research breakdown from fully effective
 * planetary output. `calculateResearchOutput` owns all per-planet multipliers,
 * including the global `research` tech multiplier, so no multiplier is applied
 * again here. Joint research factors are applied once per planet.
 */
export function computeEmpireResearchBreakdown(
  planets: ReadonlyArray<Planet>,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
  jointResearchFactorsByPlanet?: JointResearchFactorLookup
): EmpireResearchBreakdown {
  const factorFor = (planetId: number): number => {
    if (!jointResearchFactorsByPlanet) return 0;
    if ('get' in jointResearchFactorsByPlanet) {
      return (jointResearchFactorsByPlanet as ReadonlyMap<number, number>).get(planetId) ?? 0;
    }
    return (
      (jointResearchFactorsByPlanet as Readonly<Record<string, number>>)[String(planetId)] ?? 0
    );
  };

  let base = 0;
  let joint = 0;
  for (const planet of planets) {
    const output = calculateResearchOutput(planet, player, planetSpecials, techBonuses);
    base += output;
    joint += output * factorFor(planet.id);
  }
  return { base, joint, total: base + joint };
}

/**
 * Returns the minimum eco slider percentage (0-100) required to avoid
 * accumulating pollution this turn.  Returns 0 when current_gdp is 0.
 */
export function computeMinEcoPct(stats: PlanetStats): number {
  if (stats.current_gdp <= 0) return 0;
  return (stats.clean_eco_cost / stats.current_gdp) * 100;
}

/**
 * Effective maximum population before enforcing the minimum floor.
 * Each 10 pollution reduces capacity by 1.
 */
export function rawEffectiveMaxPop(planet: Planet): number {
  return (planet.max_pop ?? 0) - (planet.pollution ?? 0) / 10;
}

/**
 * Returns the effective maximum population of a planet, accounting for
 * pollution reducing capacity. Each 10 pollution reduces capacity by 1.
 * Minimum floor is the generated MIN_POPULATION.
 */
export function effectiveMaxPop(planet: Planet): number {
  return Math.max(MIN_POPULATION, rawEffectiveMaxPop(planet));
}
