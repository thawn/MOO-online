import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { pool } from '../db/connection.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import type { Star, Planet, Player } from '@mooo/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Resolve relative to repo root (packages/server/src/galaxy/ → ../../../../assets/...)
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const DEFAULT_MAP = path.join(REPO_ROOT, 'assets', 'images', 'galaxy_maps', 'm101_probability_map.png');

// ---- Star type data (mirrors star_types DB table) ----

interface StarTypeData {
  prob: number;
  prob_old: number;
  prob_young: number;
  industry_bonus: number;
  pop_growth_bonus: number;
  research_bonus: number;
  environment_bonus: number;
  size_bonus: number;
}

const STAR_TYPES: Record<string, StarTypeData> = {
  'red-dwarf': { prob: 35, prob_old: 50, prob_young: 20, industry_bonus: -20, pop_growth_bonus: -10, research_bonus: 0,   environment_bonus: -20, size_bonus: -20 },
  red:         { prob: 25, prob_old: 30, prob_young: 15, industry_bonus: -10, pop_growth_bonus: -5,  research_bonus: 0,   environment_bonus: -10, size_bonus: -10 },
  orange:      { prob: 15, prob_old: 10, prob_young: 15, industry_bonus: 0,   pop_growth_bonus: 0,   research_bonus: 0,   environment_bonus: 0,   size_bonus: 0   },
  yellow:      { prob: 10, prob_old: 5,  prob_young: 15, industry_bonus: 10,  pop_growth_bonus: 10,  research_bonus: 10,  environment_bonus: 10,  size_bonus: 5   },
  white:       { prob: 8,  prob_old: 3,  prob_young: 15, industry_bonus: 15,  pop_growth_bonus: 5,   research_bonus: 20,  environment_bonus: 5,   size_bonus: 10  },
  blue:        { prob: 4,  prob_old: 1,  prob_young: 25, industry_bonus: 20,  pop_growth_bonus: 0,   research_bonus: 30,  environment_bonus: 0,   size_bonus: 20  },
  neutron:     { prob: 2,  prob_old: 1,  prob_young: 4,  industry_bonus: 30,  pop_growth_bonus: -20, research_bonus: 30,  environment_bonus: -30, size_bonus: 0   },
  blackhole:   { prob: 1,  prob_old: 0,  prob_young: 1,  industry_bonus: 0,   pop_growth_bonus: -50, research_bonus: 50,  environment_bonus: -50, size_bonus: 0   },
};

// ---- Planet environment / size data (mirrors DB lookup tables) ----

const PLANET_ENVIRONMENTS = [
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

const PLANET_SIZES = [
  { size: 'tiny',   population: 6 },
  { size: 'small',  population: 7 },
  { size: 'medium', population: 8 },
  { size: 'large',  population: 9 },
  { size: 'huge',   population: 10 },
];

const PLANET_SPECIALS: Array<{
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

// ---- Helpers ----

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randRangeBonus(min: number, max: number, bonus: number): number {
  const input = min + Math.floor(((randInt(0, 100) + bonus) / 100) * (max - min));
  return Math.max(min, Math.min(max, input));
}

function getProbKey(age: string): 'prob' | 'prob_old' | 'prob_young' {
  if (age === 'old') return 'prob_old';
  if (age === 'young') return 'prob_young';
  return 'prob';
}

function getRandomStarType(age: string): string {
  const types = Object.keys(STAR_TYPES);
  return types[randInt(0, types.length - 1)];
}

function getWeightedProbability(type: string, r: number, g: number, b: number, age: string): number {
  const probKey = getProbKey(age);
  const typeData = STAR_TYPES[type];
  if (!typeData) return 0;

  const probSum = Object.values(STAR_TYPES).reduce((s, t) => s + t[probKey], 0);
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

function getRandomPlanetProps(starType: string, planetNo: number): {
  environment: string;
  size: string;
  max_pop: number;
} {
  const st = STAR_TYPES[starType];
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

function assignRandomSpecials(starType: string): string {
  const st = STAR_TYPES[starType];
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

// ---- Main generator ----

export async function generateGalaxy(
  numStars = 50,
  numPlayers = 2,
  mapFilename = DEFAULT_MAP,
  age = 'average',
): Promise<void> {
  if (numStars < numPlayers) {
    throw new Error('Number of players must be less than number of stars.');
  }

  // Load PNG probability map (or fall back to a flat grey image)
  let imageData: { width: number; height: number; pixels: Buffer } | null = null;
  try {
    const { data, info } = await sharp(mapFilename)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    imageData = { width: info.width, height: info.height, pixels: data };
  } catch {
    // Map file not found — proceed without probability weighting
  }

  const getPixelRgb = (x: number, y: number): { r: number; g: number; b: number } => {
    if (!imageData) return { r: 128, g: 128, b: 128 };
    const idx = (y * imageData.width + x) * 4;
    return {
      r: imageData.pixels[idx],
      g: imageData.pixels[idx + 1],
      b: imageData.pixels[idx + 2],
    };
  };

  const starMargin = 3;
  const xmax = (imageData?.width ?? 100) - starMargin;
  const ymax = (imageData?.height ?? 100) - starMargin;

  // Load star names from DB
  const [nameRows] = await pool.execute<Array<{ name: string } & import('mysql2').RowDataPacket>>(
    'SELECT name FROM star_names',
  );
  const starNamePool = nameRows.map((r) => r.name);
  const usedNameCounts: Record<string, number> = {};

  // Divide map into player domains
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
  const availableDomains = [...domains];

  // Blackout buffer to prevent overlapping stars (mirrors imagesetpixel calls)
  const blackedOut = new Set<string>();
  const isBlackedOut = (x: number, y: number) => blackedOut.has(`${x},${y}`);
  const blackOut = (x: number, y: number) => {
    for (let xc = x - 1; xc <= x + 1; xc++) {
      for (let yc = y - 1; yc <= y + 1; yc++) {
        blackedOut.add(`${xc},${yc}`);
      }
    }
  };

  const threshold = 0.01;
  const starsToInsert: Omit<Star, 'id'>[] = [];
  let starCount = 0;
  let safeCounter = 0;

  while (starCount < numStars && safeCounter < 1_000_000) {
    safeCounter++;
    let x: number, y: number, type: string, prob: number;

    if (starCount < numPlayers) {
      // Guaranteed starting yellow star in a unique domain
      const domainIdx = randInt(0, availableDomains.length - 1);
      const domain = availableDomains.splice(domainIdx, 1)[0];
      x = randInt(domain.x1, domain.x2);
      y = randInt(domain.y1, domain.y2);
      type = 'yellow';
      prob = 1;
    } else {
      x = randInt(starMargin, xmax);
      y = randInt(starMargin, ymax);
      if (isBlackedOut(x, y)) continue;
      const { r, g, b } = getPixelRgb(x, y);
      if (r === 0 && g === 0 && b === 0) continue;
      type = getRandomStarType(age);
      prob = getWeightedProbability(type, r, g, b, age);
    }

    if (prob > threshold) {
      const nameIdx = randInt(0, starNamePool.length - 1);
      const baseName = starNamePool[nameIdx];
      const count = usedNameCounts[baseName] ?? 0;
      const name = count > 0 ? `${baseName} ${count}` : baseName;
      usedNameCounts[baseName] = count + 1;

      starsToInsert.push({
        x: x / (xmax + starMargin),
        y: y / (ymax + starMargin),
        name,
        type,
      });
      blackOut(x, y);
      starCount++;
    }
  }

  // --- Persist stars ---
  await StarsRepo.deleteAll();
  const insertedStars = await StarsRepo.insertMany(starsToInsert);

  // --- Create planets for each star ---
  const letters = 'bcdefghijklmnopqrstuvwxyz'.split('');
  const planetsToInsert: Parameters<typeof PlanetsRepo.insertMany>[0] = [];

  for (const star of insertedStars) {
    const numPlanets = Math.floor((randInt(0, 6) + randInt(0, 6)) / 2);
    for (let i = 0; i < numPlanets; i++) {
      const props = getRandomPlanetProps(star.type, i);
      planetsToInsert.push({
        star_id: star.id,
        name: `${star.name} ${letters[i]}`,
        environment: props.environment,
        size: props.size,
        special: assignRandomSpecials(star.type),
        max_pop: props.max_pop,
        owner_id: null,
        population: 0,
        industry: 0,
      });
    }
  }

  await PlanetsRepo.deleteAll();
  await PlanetsRepo.insertMany(planetsToInsert);

  // --- Create players ---
  const players = await PlayersRepo.createPlayers(numPlayers);

  // --- Create homeworlds ---
  // Player i gets starting star i (the first numPlayers stars are yellow starting systems)
  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    const startingStar = insertedStars[i];
    const starPlanets = await PlanetsRepo.getByStarId(startingStar.id);

    if (starPlanets.length > 0) {
      const planet = starPlanets[randInt(0, starPlanets.length - 1)];
      await PlanetsRepo.updateHomeworld(
        planet.id,
        startingStar.id,
        player.id,
        player.species,
        player.homeworld_name,
      );
    } else {
      await PlanetsRepo.insertHomeworld(
        startingStar.id,
        player.id,
        player.species,
        player.homeworld_name,
      );
    }
  }
}
