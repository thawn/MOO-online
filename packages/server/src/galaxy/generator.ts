import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../db/connection.js';
import { resetDb } from '../db/resetDatabase.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ADVANCED_EMPIRE, calculateMaxPop, type GalaxyMode, type Star } from '@mooo/shared';
import {
  randInt,
  getWeightedProbability,
  getRandomPlanetProps,
  assignRandomSpecials,
  buildDomains,
  buildStartingCluster,
  pickStartingStarType,
  samplePlanetCount,
} from './galaxyHelpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Resolve relative to repo root (packages/server/src/galaxy/ → ../../../../assets/...)
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const DEFAULT_MAP = path.join(
  REPO_ROOT,
  'assets',
  'images',
  'galaxy_maps',
  'm101_probability_map.png'
);

// ---- Main generator ----

export interface GalaxyGenerationOptions {
  mode?: Extract<GalaxyMode, 'standard' | 'advanced_empire'>;
}

export async function generateGalaxy(
  numStars = 50,
  numPlayers = 2,
  speciesNames?: string[],
  mapFilename = DEFAULT_MAP,
  age = 'average',
  avgPlanetsPerStar = 5,
  options: GalaxyGenerationOptions = {}
): Promise<number> {
  const isAdvanced = options.mode === 'advanced_empire';
  const requiredStartingStars = isAdvanced
    ? numPlayers * ADVANCED_EMPIRE.systemsPerPlayer
    : numPlayers;
  if (numStars < requiredStartingStars) {
    throw new Error(
      isAdvanced
        ? `Advanced Empire requires at least ${requiredStartingStars} stars for ${numPlayers} players.`
        : 'Number of players must be less than number of stars.'
    );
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
  const [nameRows] = await pool.execute<Array<{ name: string } & RowDataPacket>>(
    'SELECT name FROM star_names'
  );
  const starNamePool = nameRows.map((r) => r.name);
  const usedNameCounts: Record<string, number> = {};
  const nextStarName = (): string => {
    const nameIdx = randInt(0, starNamePool.length - 1);
    const baseName = starNamePool[nameIdx];
    const count = usedNameCounts[baseName] ?? 0;
    const name = count > 0 ? `${baseName} ${count}` : baseName;
    usedNameCounts[baseName] = count + 1;
    return name;
  };

  const [starTypes, planetEnvironments, planetSizes, planetSpecials] = await Promise.all([
    GameConfigRepo.getStarTypes(),
    GameConfigRepo.getPlanetEnvironments(),
    GameConfigRepo.getPlanetSizes(),
    GameConfigRepo.getPlanetSpecials(),
  ]);
  const starTypeKeys = Object.keys(starTypes);
  if (starTypeKeys.length === 0) {
    throw new Error('No star types found in database');
  }

  // Divide map into player domains
  const domains = buildDomains(numPlayers, xmax, ymax);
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
  const reservedClusters: Array<{ x: number; y: number; radius: number }> = [];
  const isReserved = (x: number, y: number): boolean =>
    reservedClusters.some(
      (cluster) => (x - cluster.x) ** 2 + (y - cluster.y) ** 2 <= (cluster.radius + 2) ** 2
    );

  if (isAdvanced) {
    const unknownStarTypes = ADVANCED_EMPIRE.startingStarTypes.filter(
      (type) => !(type in starTypes)
    );
    if (unknownStarTypes.length > 0) {
      throw new Error(
        `Unknown Advanced Empire starting star types: ${unknownStarTypes.join(', ')}`
      );
    }
    for (let playerIndex = 0; playerIndex < numPlayers; playerIndex++) {
      const domainIdx = randInt(0, availableDomains.length - 1);
      const domain = availableDomains.splice(domainIdx, 1)[0];
      const cluster = buildStartingCluster(domain, ADVANCED_EMPIRE.systemsPerPlayer);
      reservedClusters.push({
        x: cluster.center.x,
        y: cluster.center.y,
        radius: cluster.radius,
      });
      for (const position of cluster.stars) {
        starsToInsert.push({
          x: position.x / (xmax + starMargin),
          y: position.y / (ymax + starMargin),
          name: nextStarName(),
          type: pickStartingStarType(ADVANCED_EMPIRE.startingStarTypes),
          deployment_target_star_id: null,
          defend_only_owners: '',
        });
        blackOut(position.x, position.y);
        starCount++;
      }
    }
  }

  // Generate stars until we have enough, or we've tried a million times (to prevent infinite loops if the map is too sparse or numStars is too high)
  // TODO: rather than random sampling xy coordinates, we could sample randomly from the pixels that are still available (non-blacked-out) to guarantee termination and better performance on sparse maps. If we run out of pixels before hitting numStars, we stop and throw a warning.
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
      if (isBlackedOut(x, y) || isReserved(x, y)) continue;
      const { r, g, b } = getPixelRgb(x, y);
      if (r === 0 && g === 0 && b === 0) continue;
      type = starTypeKeys[randInt(0, starTypeKeys.length - 1)];
      prob = getWeightedProbability(type, r, g, b, age, starTypes);
    }

    if (prob > threshold) {
      starsToInsert.push({
        x: x / (xmax + starMargin),
        y: y / (ymax + starMargin),
        name: nextStarName(),
        type,
        deployment_target_star_id: null,
        defend_only_owners: '',
      });
      blackOut(x, y);
      starCount++;
    }
  }

  // --- Recreate ALL tables for complete isolation ---
  await resetDb(pool as import('../db/sqlitePool.js').SqlitePool);
  const insertedStars = await StarsRepo.insertMany(starsToInsert);

  // --- Create players ---
  const players = await PlayersRepo.createPlayers(numPlayers, speciesNames);
  if (players.length === 0)
    throw new Error('No players were created — is the species table empty?');

  // --- Create planets for each star ---
  const letters = 'bcdefghijklmnopqrstuvwxyz'.split('');
  const planetsToInsert: Parameters<typeof PlanetsRepo.insertMany>[0] = [];
  const startingStarCount = isAdvanced ? players.length * ADVANCED_EMPIRE.systemsPerPlayer : 0;

  if (isAdvanced) {
    const sizeConfig = planetSizes.find((size) => size.size === ADVANCED_EMPIRE.planetSize);
    const environmentConfig = planetEnvironments.find(
      (environment) => environment.environment === ADVANCED_EMPIRE.planetEnvironment
    );
    if (!sizeConfig || !environmentConfig) {
      throw new Error('Advanced Empire planet configuration is missing from the database');
    }
    if (ADVANCED_EMPIRE.systems.length !== ADVANCED_EMPIRE.systemsPerPlayer) {
      throw new Error('Advanced Empire system configuration is invalid');
    }
    const knownSpecials = new Set(planetSpecials.map((special) => special.special));
    const maxPop = calculateMaxPop(sizeConfig.population, environmentConfig.population_factor);

    for (let playerIndex = 0; playerIndex < players.length; playerIndex++) {
      const player = players[playerIndex];
      for (let systemIndex = 0; systemIndex < ADVANCED_EMPIRE.systemsPerPlayer; systemIndex++) {
        const star = insertedStars[playerIndex * ADVANCED_EMPIRE.systemsPerPlayer + systemIndex];
        const specials = ADVANCED_EMPIRE.systems[systemIndex].specials;
        for (let planetIndex = 0; planetIndex < specials.length; planetIndex++) {
          const special = specials[planetIndex];
          if (!knownSpecials.has(special)) {
            throw new Error(`Unknown Advanced Empire planet special '${special}'`);
          }
          const isHomeworld = systemIndex === 0 && planetIndex === 0;
          planetsToInsert.push({
            star_id: star.id,
            name: isHomeworld ? player.homeworld_name : `${star.name} ${letters[planetIndex]}`,
            environment: ADVANCED_EMPIRE.planetEnvironment,
            size: ADVANCED_EMPIRE.planetSize,
            special,
            max_pop: maxPop,
            owner_id: player.id,
            population: maxPop,
            industry: Math.round(maxPop * player.industry_per_capita),
            troops: 0,
          });
        }
      }
    }
  }

  for (let starIndex = 0; starIndex < insertedStars.length; starIndex++) {
    const star = insertedStars[starIndex];
    const numPlanets = samplePlanetCount(avgPlanetsPerStar);
    const letterOffset =
      isAdvanced && starIndex < startingStarCount
        ? ADVANCED_EMPIRE.systems[starIndex % ADVANCED_EMPIRE.systemsPerPlayer].specials.length
        : 0;
    for (let i = 0; i < numPlanets; i++) {
      const props = getRandomPlanetProps(star.type, i, starTypes, planetEnvironments, planetSizes);
      planetsToInsert.push({
        star_id: star.id,
        name: `${star.name} ${letters[letterOffset + i]}`,
        environment: props.environment,
        size: props.size,
        special: assignRandomSpecials(
          star.type,
          props.environment,
          planetSizes,
          planetEnvironments,
          planetSpecials,
          starTypes
        ),
        max_pop: props.max_pop,
        owner_id: null,
        population: 0,
        industry: Math.round(props.max_pop * 100),
        troops: 0,
      });
    }
  }

  await PlanetsRepo.insertMany(planetsToInsert);

  if (!isAdvanced) {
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
          player.homeworld_name
        );
      } else {
        await PlanetsRepo.insertHomeworld(
          startingStar.id,
          player.id,
          player.species,
          player.homeworld_name
        );
      }
    }
  }

  return players[0].id;
}
