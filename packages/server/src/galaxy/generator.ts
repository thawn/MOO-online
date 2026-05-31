import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../db/connection.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { BattleResultsRepo } from '../db/repositories/BattleResultsRepo.js';
import type { Star } from '@mooo/shared';
import {
  randInt,
  getWeightedProbability,
  getRandomPlanetProps,
  assignRandomSpecials,
  buildDomains,
  poissonSample,
} from './galaxyHelpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Resolve relative to repo root (packages/server/src/galaxy/ → ../../../../assets/...)
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const DEFAULT_MAP = path.join(REPO_ROOT, 'assets', 'images', 'galaxy_maps', 'm101_probability_map.png');

// ---- Main generator ----

export async function generateGalaxy(
  numStars = 50,
  numPlayers = 2,
  speciesNames?: string[],
  mapFilename = DEFAULT_MAP,
  age = 'average',
  avgPlanetsPerStar = 5,
): Promise<number> {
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
  const [nameRows] = await pool.execute<Array<{ name: string } & RowDataPacket>>(
    'SELECT name FROM star_names',
  );
  const starNamePool = nameRows.map((r) => r.name);
  const usedNameCounts: Record<string, number> = {};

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
      if (isBlackedOut(x, y)) continue;
      const { r, g, b } = getPixelRgb(x, y);
      if (r === 0 && g === 0 && b === 0) continue;
      type = starTypeKeys[randInt(0, starTypeKeys.length - 1)];
      prob = getWeightedProbability(type, r, g, b, age, starTypes);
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

  // --- Nuke ALL runtime tables for complete isolation ---
  // Foreign key order: children first, then parents
  await ShipBuildQueueRepo.deleteAll();
  await ShipsRepo.deleteAll();
  await ShipDesignsRepo.deleteAll();
  await ExploredStarsRepo.deleteAll();
  await PlayerTechsRepo.deleteAll();
  await PlayerResearchAllocationRepo.deleteAll();
  await BattleResultsRepo.deleteAll();
  await StarsRepo.deleteAll();
  await PlanetsRepo.deleteAll();
  await PlayersRepo.deleteAll();
  const { resetAutoIncrement } = await import('../db/connection.js');
  await resetAutoIncrement('stars');
  await resetAutoIncrement('planets');
  await resetAutoIncrement('ships');
  await resetAutoIncrement('ship_build_queue');
  await resetAutoIncrement('players');
  await resetAutoIncrement('ship_designs');
  await resetAutoIncrement('battle_results');
  if ('checkpoint' in pool) pool.checkpoint();
  const insertedStars = await StarsRepo.insertMany(starsToInsert);

  // --- Create planets for each star ---
  const letters = 'bcdefghijklmnopqrstuvwxyz'.split('');
  const planetsToInsert: Parameters<typeof PlanetsRepo.insertMany>[0] = [];

  for (const star of insertedStars) {
    const numPlanets = Math.max(1, poissonSample(avgPlanetsPerStar));
    for (let i = 0; i < numPlanets; i++) {
      const props = getRandomPlanetProps(star.type, i, starTypes, planetEnvironments, planetSizes);
      planetsToInsert.push({
        star_id: star.id,
        name: `${star.name} ${letters[i]}`,
        environment: props.environment,
        size: props.size,
        special: assignRandomSpecials(star.type, starTypes, planetSpecials),
        max_pop: props.max_pop,
        owner_id: null,
        population: 0,
        industry: 0,
      });
    }
  }

  await PlanetsRepo.insertMany(planetsToInsert);

  // --- Create players ---
  const players = await PlayersRepo.createPlayers(numPlayers, speciesNames);
  if (players.length === 0) throw new Error('No players were created — is the species table empty?');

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

  return players[0].id;
}
