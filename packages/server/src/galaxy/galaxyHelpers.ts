/**
 * Pure helper functions for galaxy generation — no DB, no sharp dependency.
 * Extracted from generator.ts so they can be unit-tested.
 */

import { calculateMaxPop } from '@mooo/shared';
import type {
  PlanetEnvironmentConfig,
  PlanetSizeConfig,
  PlanetSpecialConfig,
  StarTypeConfig,
} from '@mooo/shared/types';

// ---- Galaxy config types ----

export type StarTypesMap = Record<string, StarTypeConfig>;
export type { PlanetEnvironmentConfig, PlanetSizeConfig, PlanetSpecialConfig, StarTypeConfig };

// ---- Pure helpers ----

export const VALID_GALAXY_AGES = ['young', 'average', 'old'] as const;
export type GalaxyAge = (typeof VALID_GALAXY_AGES)[number];

export function isValidGalaxyAge(age: string): age is GalaxyAge {
  return (VALID_GALAXY_AGES as readonly string[]).includes(age);
}

export function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Sample a random integer from a Poisson distribution with the given mean
 * using Knuth's algorithm. Suitable for small-to-moderate lambda values.
 *
 * @param lambda - The mean of the Poisson distribution (must be > 0).
 * @returns A non-negative integer drawn from Poisson(lambda).
 */
export function poissonSample(lambda: number): number {
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= Math.random();
  } while (p > L);
  return k - 1;
}

/**
 * Sample the number of planets for a star.
 *
 * Wraps {@link poissonSample} with a minimum of 1, ensuring every star has
 * at least one planet regardless of the random draw.
 *
 * @param avgPlanetsPerStar  The Poisson lambda (mean planet count).
 * @returns An integer ≥ 1.
 */
export function samplePlanetCount(avgPlanetsPerStar: number): number {
  return Math.max(1, poissonSample(avgPlanetsPerStar));
}

export function randRangeBonus(min: number, max: number, bonus: number): number {
  const input = min + Math.floor(((randInt(0, 100) + bonus) / 100) * (max - min));
  return Math.max(min, Math.min(max, input));
}

export function getProbKey(age: string): 'prob' | 'prob_old' | 'prob_young' {
  if (age === 'old') return 'prob_old';
  if (age === 'young') return 'prob_young';
  return 'prob';
}

export function getWeightedProbability(
  type: string,
  r: number,
  g: number,
  b: number,
  age: string,
  starTypes: StarTypesMap
): number {
  const probKey = getProbKey(age);
  const typeData = starTypes[type];
  if (!typeData) return 0;

  const probSum = Object.values(starTypes).reduce((s, t) => s + t[probKey], 0);
  let prob = (typeData[probKey] / probSum) * (randInt(0, 100) / 100);

  switch (type) {
    case 'red-dwarf':
    case 'red':
    case 'neutron':
      return prob * (r / 128);
    case 'blackhole':
      return prob * (r / 128);
    case 'orange':
      return prob * ((2 * r + g) / 384);
    case 'yellow':
      return prob * ((r + g) / 255);
    case 'white':
      return prob * ((r + g + b) / 384);
    case 'blue':
      return prob * (b / 128);
    default:
      return prob;
  }
}

export function getRandomPlanetProps(
  starType: string,
  planetNo: number,
  starTypes: StarTypesMap,
  planetEnvironments: PlanetEnvironmentConfig[],
  planetSizes: PlanetSizeConfig[]
): {
  environment: string;
  size: string;
  max_pop: number;
} {
  const st = starTypes[starType];
  const numEnv = planetEnvironments.length;
  const numSizes = planetSizes.length;

  const envBonus = (planetNo === 3 ? 10 : 0) + (st?.environment_bonus ?? 0);
  const sizeBonus = st?.size_bonus ?? 0;

  const envIdx = randRangeBonus(0, numEnv - 2, envBonus);
  const sizeIdx = randRangeBonus(0, numSizes - 1, sizeBonus);

  const env = planetEnvironments[envIdx];
  const size = planetSizes[sizeIdx];

  return {
    environment: env.environment,
    size: size.size,
    max_pop: calculateMaxPop(size.population, env.population_factor),
  };
}

/** Environments worse than this threshold are not eligible for the 'fertile' special. */
const FERTILE_MAX_ENV = 'minimal';

export function assignRandomSpecials(
  starType: string,
  environment: string,
  planetSizes: PlanetSizeConfig[],
  planetEnvironments: PlanetEnvironmentConfig[],
  planetSpecials: PlanetSpecialConfig[],
  starTypes: StarTypesMap
): string {
  const st = starTypes[starType];
  const envIdx = planetEnvironments.findIndex((e) => e.environment === environment);
  const fertileIdx = planetEnvironments.findIndex((e) => e.environment === FERTILE_MAX_ENV);
  const tooHarshForFertile = envIdx >= 0 && envIdx < fertileIdx;

  const filteredSpecials = tooHarshForFertile
    ? planetSpecials.filter((s) => s.special !== 'fertile')
    : planetSpecials;

  const bonusTargets = [...new Set(filteredSpecials.map((s) => s.applied_to))];
  const result: string[] = [];

  for (const bonusTarget of bonusTargets) {
    const bonus = st ? ((st as unknown as Record<string, number>)[`${bonusTarget}_bonus`] ?? 0) : 0;
    const diceRoll = randRangeBonus(0, 100, bonus);
    const candidates = filteredSpecials.filter((s) => s.applied_to === bonusTarget);

    let chosen = '';
    for (const c of candidates) {
      if (c.prob_cutoff < 50 && diceRoll < c.prob_cutoff) {
        chosen = c.special;
        break;
      } else if (c.prob_cutoff > 50 && diceRoll > c.prob_cutoff) {
        chosen = c.special;
      }
    }
    if (chosen) result.push(chosen);
  }

  return result.length > 0 ? result.join(',') : 'none';
}

/**
 * Compute the map domain grid for splitting the galaxy map among players.
 * Returns an array of {x1,x2,y1,y2} rectangles (normalised 0–1 then scaled by xmax/ymax).
 */
export function buildDomains(
  numPlayers: number,
  xmax: number,
  ymax: number
): Array<{ x1: number; x2: number; y1: number; y2: number }> {
  const domainColsRows = Math.ceil(Math.sqrt(numPlayers));
  const domainSize = 1 / domainColsRows;
  const domains: Array<{ x1: number; x2: number; y1: number; y2: number }> = [];
  for (let i = 0; i < domainColsRows ** 2; i++) {
    const row = Math.floor(i / domainColsRows);
    const col = i % domainColsRows;
    domains.push({
      x1: Math.round((col * domainSize + 0.2 * domainSize) * xmax),
      x2: Math.round(((col + 1) * domainSize - 0.2 * domainSize) * xmax),
      y1: Math.round((row * domainSize + 0.2 * domainSize) * ymax),
      y2: Math.round(((row + 1) * domainSize - 0.2 * domainSize) * ymax),
    });
  }
  return domains;
}

export interface MapDomain {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

export interface StartingClusterPlacement {
  center: { x: number; y: number };
  radius: number;
  stars: Array<{ x: number; y: number }>;
}

function pickClusterCoordinate(min: number, max: number): number {
  if (max <= min) return Math.round((min + max) / 2);
  return randInt(Math.ceil(min), Math.floor(max));
}

export function buildStartingCluster(
  domain: MapDomain,
  systemCount: number
): StartingClusterPlacement {
  if (!Number.isInteger(systemCount) || systemCount < 1) {
    throw new Error('systemCount must be a positive integer');
  }
  if (domain.x2 < domain.x1 || domain.y2 < domain.y1) {
    throw new Error('Invalid map domain');
  }

  const width = domain.x2 - domain.x1;
  const height = domain.y2 - domain.y1;
  const minDimension = Math.min(width, height);
  const radius = systemCount === 1 ? 0 : Math.min(6, Math.max(1, Math.floor(minDimension * 0.25)));

  const cx = pickClusterCoordinate(domain.x1 + radius, domain.x2 - radius);
  const cy = pickClusterCoordinate(domain.y1 + radius, domain.y2 - radius);

  let offsets: Array<{ x: number; y: number }>;
  if (systemCount === 1) {
    offsets = [{ x: 0, y: 0 }];
  } else if (systemCount === 2) {
    offsets = [
      { x: -radius, y: 0 },
      { x: radius, y: 0 },
    ];
  } else if (systemCount === 3) {
    offsets = [
      { x: 0, y: -radius },
      { x: -radius, y: radius },
      { x: radius, y: radius },
    ];
  } else {
    offsets = Array.from({ length: systemCount }, (_, index) => {
      const angle = (2 * Math.PI * index) / systemCount;
      return {
        x: Math.round(radius * Math.cos(angle)),
        y: Math.round(radius * Math.sin(angle)),
      };
    });
  }

  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

  return {
    center: { x: cx, y: cy },
    radius,
    stars: offsets.map((offset) => ({
      x: clamp(cx + offset.x, domain.x1, domain.x2),
      y: clamp(cy + offset.y, domain.y1, domain.y2),
    })),
  };
}
