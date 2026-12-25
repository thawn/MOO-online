import fs from 'node:fs';
import path from 'node:path';
import type { AiConfig, AiDifficulty, DeepPartial } from '@mooo/ai';
import { isAiDifficulty } from '@mooo/ai';
import type { TrainerContestant, TrainerResults } from './types.js';

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const args: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq !== -1) {
      args[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      args[key] = next;
      i++;
    } else {
      args[key] = true;
    }
  }
  return args;
}

function requireString(value: string | boolean | undefined, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required option --${name}`);
  }
  return value;
}

function optionalInt(value: string | boolean | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string') throw new Error(`Option --${name} requires a number`);
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`Option --${name} must be a positive number`);
  }
  return Math.floor(num);
}

function loadContestants(filePath: string): TrainerContestant[] {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && 'contestants' in raw
      ? (raw as { contestants: unknown }).contestants
      : null;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error('Config file must contain a non-empty "contestants" array');
  }
  const seen = new Set<string>();
  return list.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Contestant #${index + 1} must be an object`);
    }
    const name = (entry as { name?: unknown }).name;
    if (typeof name !== 'string' || name.trim() === '') {
      throw new Error(`Contestant #${index + 1} must have a non-empty "name"`);
    }
    if (seen.has(name)) throw new Error(`Duplicate contestant name "${name}"`);
    seen.add(name);
    const config = (entry as { config?: unknown }).config;
    if (config !== undefined && (typeof config !== 'object' || config === null)) {
      throw new Error(`Contestant "${name}" config must be an object`);
    }
    const difficultyRaw = (entry as { difficulty?: unknown }).difficulty;
    let difficulty: AiDifficulty | undefined;
    if (difficultyRaw !== undefined) {
      if (typeof difficultyRaw !== 'string' || !isAiDifficulty(difficultyRaw)) {
        throw new Error(
          `Contestant "${name}" difficulty must be one of: easy, medium, hard, impossible`
        );
      }
      difficulty = difficultyRaw;
    }
    return {
      name,
      difficulty,
      config: (config ?? {}) as DeepPartial<AiConfig>,
    };
  });
}

function printSummary(results: TrainerResults): void {
  console.log('\nTrainer results');
  console.log('================');
  for (const game of results.games) {
    const winnerText = game.winner
      ? `${game.winner.contestant} (${game.winner.victoryType})`
      : 'no winner (turn limit)';
    console.log(
      `Game ${game.game}: ${game.turnsPlayed} turns — ${winnerText}${
        game.replayFile ? ` — replay: ${game.replayFile}` : ''
      }`
    );
  }
  console.log('\nContestant summary');
  console.log(
    'Name'.padEnd(20) +
      'Games'.padStart(6) +
      'Wins'.padStart(6) +
      'Win%'.padStart(8) +
      'Pop'.padStart(9) +
      'GDP'.padStart(10) +
      'Planets'.padStart(9) +
      'Stars'.padStart(7) +
      'Ships'.padStart(7) +
      'Warships'.padStart(10) +
      'Techs'.padStart(7) +
      'Wars'.padStart(6) +
      'Treaties'.padStart(10) +
      'Broken'.padStart(8)
  );
  for (const c of results.contestants) {
    console.log(
      c.name.slice(0, 19).padEnd(20) +
        String(c.games).padStart(6) +
        String(c.wins).padStart(6) +
        `${(c.winRate * 100).toFixed(1)}%`.padStart(8) +
        String(c.avgFinal.population).padStart(9) +
        String(c.avgFinal.gdp).padStart(10) +
        String(c.avgFinal.ownedPlanets).padStart(9) +
        String(c.avgFinal.ownedStarSystems).padStart(7) +
        String(c.avgFinal.totalShips).padStart(7) +
        String(c.avgFinal.warships).padStart(10) +
        String(c.avgFinal.techsResearched).padStart(7) +
        String(c.diplomacy.warsDeclared).padStart(6) +
        String(c.diplomacy.treatiesFormed).padStart(10) +
        String(c.diplomacy.treatiesBroken).padStart(8)
    );
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      `Usage: npm run trainer -w packages/server -- --configs <file> [options]

Options:
  --configs <file>      JSON file with { contestants: [{ name, difficulty?, config? }] }
  --games <n>           Number of games to simulate (default 1)
  --turns <n>           Max turns per game (default 200)
  --players <n>         Players per game (default: number of contestants)
  --stars <n>           Stars per galaxy (default 50)
  --age <age>           Galaxy age: young|average|old (default average)
  --avg-planets <n>     Average planets per star (default 5)
  --out <file>          Results JSON path (default trainer-results.json)
  --replay-dir <dir>    Directory for replay snapshots (default trainer-replays)
  --no-replay           Do not write replay snapshots
  --seed <n>            Deterministic RNG seed for reproducible games
  --keep-db <file>      Preserve the final SQLite database at this path`
    );
    return;
  }

  const configPath = requireString(args.configs, 'configs');
  const contestants = loadContestants(configPath);
  const games = optionalInt(args.games, 1, 'games');
  const turns = optionalInt(args.turns, 200, 'turns');
  const players = optionalInt(args.players, contestants.length, 'players');
  const stars = optionalInt(args.stars, 50, 'stars');
  const avgPlanetsPerStar = optionalInt(args['avg-planets'], 5, 'avg-planets');
  const galaxyAge = typeof args.age === 'string' ? args.age : 'average';
  const outFile = args.out === undefined ? 'trainer-results.json' : requireString(args.out, 'out');
  const replayDir = args['no-replay']
    ? null
    : args['replay-dir'] === undefined
      ? 'trainer-replays'
      : requireString(args['replay-dir'], 'replay-dir');
  const keepDb = typeof args['keep-db'] === 'string' ? path.resolve(args['keep-db']) : null;
  let seed: number | null = null;
  if (args.seed !== undefined) {
    if (typeof args.seed !== 'string' || !Number.isFinite(Number(args.seed))) {
      throw new Error('Option --seed requires a number');
    }
    seed = Math.floor(Number(args.seed));
  }

  if (keepDb) {
    fs.mkdirSync(path.dirname(keepDb), { recursive: true });
  }
  process.env.DB_DRIVER = 'sqlite';
  process.env.SQLITE_FILE = keepDb ?? ':memory:';

  const { runTrainer } = await import('./runner.js');
  const results = await runTrainer({
    contestants,
    games,
    turns,
    players,
    stars,
    galaxyAge,
    avgPlanetsPerStar,
    replayDir,
    outFile,
    seed,
  });

  if (keepDb) {
    const { pool } = await import('../db/connection.js');
    const sqlitePool = pool as unknown as { checkpoint?: () => void };
    sqlitePool.checkpoint?.();
  }

  if (outFile && outFile !== 'none') {
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
  }

  printSummary(results);
  if (outFile && outFile !== 'none') console.log(`\nResults written to ${outFile}`);
  if (keepDb) console.log(`Final database preserved at ${keepDb}`);
  if (replayDir) console.log(`Replay snapshots written to ${replayDir}/`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
