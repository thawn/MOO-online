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

function randomUnit(rng: () => number): number {
  return Math.min(0.999999999, Math.max(0, rng()));
}

function pickClusterCoordinate(min: number, max: number, rng: () => number): number {
  const low = Math.ceil(min);
  const high = Math.floor(max);
  if (high <= low) return Math.round((min + max) / 2);
  return low + Math.floor(randomUnit(rng) * (high - low + 1));
}

export function pickStartingStarType(
  allowedTypes: readonly string[],
  rng: () => number = Math.random
): string {
  if (allowedTypes.length === 0) {
    throw new Error('At least one starting star type must be allowed');
  }
  const index = Math.floor(randomUnit(rng) * allowedTypes.length);
  return allowedTypes[index];
}

function fallbackClusterStars(
  centerX: number,
  centerY: number,
  radius: number,
  systemCount: number
): Array<{ x: number; y: number }> {
  if (systemCount === 1) return [{ x: centerX, y: centerY }];
  if (systemCount === 2) {
    return [
      { x: centerX, y: centerY },
      { x: centerX + radius, y: centerY },
    ];
  }
  if (systemCount === 3) {
    if (radius >= 3) {
      return [
        { x: centerX, y: centerY },
        { x: centerX + radius, y: centerY },
        { x: centerX + radius - 1, y: centerY + radius },
      ];
    }
    if (radius === 2) {
      return [
        { x: centerX, y: centerY },
        { x: centerX + 2, y: centerY },
        { x: centerX, y: centerY + 1 },
      ];
    }
    return [
      { x: centerX, y: centerY },
      { x: centerX + 1, y: centerY },
      { x: centerX, y: centerY + 1 },
    ];
  }
  return Array.from({ length: systemCount }, (_, index) => {
    const angle = (2 * Math.PI * index) / systemCount;
    return {
      x: centerX + Math.round(radius * Math.cos(angle)),
      y: centerY + Math.round(radius * Math.sin(angle)),
    };
  });
}

function pairwiseDistances(stars: Array<{ x: number; y: number }>): number[] {
  const distances: number[] = [];
  for (let i = 0; i < stars.length; i++) {
    for (let j = i + 1; j < stars.length; j++) {
      distances.push(Math.hypot(stars[i].x - stars[j].x, stars[i].y - stars[j].y));
    }
  }
  return distances;
}

function isValidClusterLayout(stars: Array<{ x: number; y: number }>, radius: number): boolean {
  const distances = pairwiseDistances(stars);
  if (stars.length === 3) {
    const sorted = [...distances].sort((a, b) => a - b);
    const minGap = Math.max(0.5, radius * 0.15);
    if (sorted[1] - sorted[0] < minGap || sorted[2] - sorted[1] < minGap) {
      return false;
    }
    const [a, b, c] = stars;
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
    if (area < 1) return false;
  } else if (stars.length > 3) {
    const rounded = new Set(distances.map((distance) => distance.toFixed(6)));
    if (rounded.size === 1) return false;
  }
  return true;
}

export function buildStartingCluster(
  domain: MapDomain,
  systemCount: number,
  rng: () => number = Math.random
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
  if (systemCount === 1) {
    const x = pickClusterCoordinate(domain.x1, domain.x2, rng);
    const y = pickClusterCoordinate(domain.y1, domain.y2, rng);
    return { center: { x, y }, radius: 0, stars: [{ x, y }] };
  }

  const radius = Math.min(6, Math.max(1, Math.floor(minDimension * 0.25)));
  if (radius < 1) {
    throw new Error('Map domain is too small for a starting cluster');
  }
  const minSeparation = Math.max(1, Math.min(radius, Math.ceil(radius * 0.65)));
  const cx = pickClusterCoordinate(domain.x1 + radius, domain.x2 - radius, rng);
  const cy = pickClusterCoordinate(domain.y1 + radius, domain.y2 - radius, rng);

  const maxAttempts = 400;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const stars: Array<{ x: number; y: number }> = [];
    let failed = false;
    for (let index = 0; index < systemCount; index++) {
      let placed = false;
      for (let tries = 0; tries < 60; tries++) {
        const angle = randomUnit(rng) * 2 * Math.PI;
        const distance = minSeparation + randomUnit(rng) * Math.max(0, radius - minSeparation);
        const offsetX = Math.round(Math.cos(angle) * distance);
        const offsetY = Math.round(Math.sin(angle) * distance);
        if (offsetX * offsetX + offsetY * offsetY > radius * radius) continue;
        const x = cx + offsetX;
        const y = cy + offsetY;
        if (
          x < domain.x1 ||
          x > domain.x2 ||
          y < domain.y1 ||
          y > domain.y2 ||
          stars.some((star) => Math.hypot(star.x - x, star.y - y) < minSeparation)
        ) {
          continue;
        }
        stars.push({ x, y });
        placed = true;
        break;
      }
      if (!placed) {
        failed = true;
        break;
      }
    }
    if (!failed && isValidClusterLayout(stars, radius)) {
      return { center: { x: cx, y: cy }, radius, stars };
    }
  }

  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  return {
    center: { x: cx, y: cy },
    radius,
    stars: fallbackClusterStars(cx, cy, radius, systemCount).map((star) => ({
      x: clamp(star.x, domain.x1, domain.x2),
      y: clamp(star.y, domain.y1, domain.y2),
    })),
  };
}
