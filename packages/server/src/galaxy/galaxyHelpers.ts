/**
 * Pure helper functions for galaxy generation — no DB, no sharp dependency.
 * Extracted from generator.ts so they can be unit-tested.
 */

// ---- Star type data ----

export interface StarTypeData {
  prob: number;
  prob_old: number;
  prob_young: number;
  industry_bonus: number;
  pop_growth_bonus: number;
  research_bonus: number;
  environment_bonus: number;
  size_bonus: number;
}

export type StarTypesMap = Record<string, StarTypeData>;

export const STAR_TYPES: StarTypesMap = {
  'red-dwarf': { prob: 28, prob_old: 30, prob_young: 15, industry_bonus: -10, pop_growth_bonus:   5, research_bonus:   0, environment_bonus:  -5, size_bonus: -10 },
  red:         { prob: 25, prob_old: 27, prob_young: 20, industry_bonus:  -5, pop_growth_bonus:   5, research_bonus:   0, environment_bonus:   0, size_bonus:  -5 },
  orange:      { prob: 20, prob_old: 22, prob_young: 18, industry_bonus:  -2, pop_growth_bonus:   7, research_bonus:   0, environment_bonus:  10, size_bonus:   0 },
  yellow:      { prob: 17, prob_old: 17, prob_young: 15, industry_bonus:   0, pop_growth_bonus:  10, research_bonus:   5, environment_bonus:  15, size_bonus:   5 },
  white:       { prob: 15, prob_old: 10, prob_young: 20, industry_bonus:   5, pop_growth_bonus:   0, research_bonus:   0, environment_bonus:   5, size_bonus:  10 },
  blue:        { prob: 10, prob_old:  5, prob_young: 15, industry_bonus:  10, pop_growth_bonus: -10, research_bonus:   0, environment_bonus: -10, size_bonus:  15 },
  neutron:     { prob:  3, prob_old:  5, prob_young:  2, industry_bonus:  30, pop_growth_bonus: -100, research_bonus: -50, environment_bonus: -40, size_bonus: -25 },
  blackhole:   { prob:  2, prob_old:  4, prob_young:  1, industry_bonus:  50, pop_growth_bonus: -100, research_bonus: -80, environment_bonus: -80, size_bonus: -50 },
};

// ---- Planet environment / size / specials data ----

export const PLANET_ENVIRONMENTS = [
  { environment: 'radiated',  population_factor: 0.1 },
  { environment: 'toxic',     population_factor: 0.2 },
  { environment: 'inferno',   population_factor: 0.3 },
  { environment: 'dead',      population_factor: 0.4 },
  { environment: 'tundra',    population_factor: 0.5 },
  { environment: 'barren',    population_factor: 0.6 },
  { environment: 'minimal',   population_factor: 0.7 },
  { environment: 'desert',    population_factor: 0.8 },
  { environment: 'steppe',    population_factor: 0.9 },
  { environment: 'arid',      population_factor: 1.0 },
  { environment: 'ocean',     population_factor: 1.1 },
  { environment: 'terran',    population_factor: 1.2 },
  { environment: 'gaia',      population_factor: 1.5 },
];

export const PLANET_SIZES = [
  { size: 'tiny',   population: 6 },
  { size: 'small',  population: 7 },
  { size: 'medium', population: 8 },
  { size: 'large',  population: 9 },
  { size: 'huge',   population: 10 },
];

export const PLANET_SPECIALS: Array<{
  special: string;
  bonus_factor: number;
  applied_to: string;
  prob_cutoff: number;
}> = [
  { special: 'ultra-poor', bonus_factor: 0.33, applied_to: 'industry',   prob_cutoff: 3   },
  { special: 'poor',       bonus_factor: 0.66, applied_to: 'industry',   prob_cutoff: 6   },
  { special: 'rich',       bonus_factor: 2,    applied_to: 'industry',   prob_cutoff: 93  },
  { special: 'ultra-rich', bonus_factor: 3,    applied_to: 'industry',   prob_cutoff: 96  },
  { special: 'artifacts',  bonus_factor: 2,    applied_to: 'research',   prob_cutoff: 97  },
  { special: 'orion',      bonus_factor: 4,    applied_to: 'research',   prob_cutoff: 100 },
  { special: 'hostile',    bonus_factor: 0.5,  applied_to: 'pop_growth', prob_cutoff: 6   },
  { special: 'fertile',    bonus_factor: 1.5,  applied_to: 'pop_growth', prob_cutoff: 97  },
  { special: 'gaia',       bonus_factor: 2,    applied_to: 'pop_growth', prob_cutoff: 100 },
];

// ---- Pure helpers ----

export function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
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
  starTypes: StarTypesMap = STAR_TYPES,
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
    case 'blackhole': return prob * (r / 128);
    case 'orange':    return prob * ((2 * r + g) / 384);
    case 'yellow':    return prob * ((r + g) / 255);
    case 'white':     return prob * ((r + g + b) / 384);
    case 'blue':      return prob * (b / 128);
    default:          return prob;
  }
}

export function getRandomPlanetProps(
  starType: string,
  planetNo: number,
  starTypes?: StarTypesMap,
): {
  environment: string;
  size: string;
  max_pop: number;
}
export function getRandomPlanetProps(
  starType: string,
  planetNo: number,
  starTypes: StarTypesMap = STAR_TYPES,
): {
  environment: string;
  size: string;
  max_pop: number;
} {
  const st = starTypes[starType];
  const numEnv = PLANET_ENVIRONMENTS.length;
  const numSizes = PLANET_SIZES.length;

  const envBonus = (planetNo === 3 ? 10 : 0) + (st?.environment_bonus ?? 0);
  const sizeBonus = st?.size_bonus ?? 0;

  const envIdx = randRangeBonus(0, numEnv - 2, envBonus);
  const sizeIdx = randRangeBonus(0, numSizes - 1, sizeBonus);

  const env = PLANET_ENVIRONMENTS[envIdx];
  const size = PLANET_SIZES[sizeIdx];

  return {
    environment: env.environment,
    size: size.size,
    max_pop: Math.round(size.population * env.population_factor),
  };
}

export function assignRandomSpecials(
  starType: string,
  starTypes: StarTypesMap = STAR_TYPES,
): string {
  const st = starTypes[starType];
  const bonusTargets = [...new Set(PLANET_SPECIALS.map((s) => s.applied_to))];
  const result: string[] = [];

  for (const bonusTarget of bonusTargets) {
    const bonus = st ? ((st as unknown as Record<string, number>)[`${bonusTarget}_bonus`] ?? 0) : 0;
    const diceRoll = randRangeBonus(0, 100, bonus);
    const candidates = PLANET_SPECIALS.filter((s) => s.applied_to === bonusTarget);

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
  ymax: number,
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
