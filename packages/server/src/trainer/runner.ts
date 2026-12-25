import fs from 'node:fs';
import path from 'node:path';
import type { AiConfig } from '@mooo/ai';
import { resolveAiConfig, resolveDifficultyConfig } from '@mooo/ai';
import { generateGalaxy } from '../galaxy/generator.js';
import { initializeGalaxyPlayers } from '../services/galaxySetup.js';
import { executeNextTurn } from '../services/nextTurn.js';
import { checkVictory } from '../services/checkVictory.js';
import { buildGameSnapshot } from '../services/exportGame.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { collectMetrics } from './metrics.js';
import type {
  ContestantSummary,
  GameSummary,
  PlayerSlot,
  TrainerMetrics,
  TrainerOptions,
  TrainerResults,
  TreatyEventCounts,
} from './types.js';

const FINAL_METRIC_KEYS = [
  'population',
  'gdp',
  'ownedPlanets',
  'ownedStarSystems',
  'totalShips',
  'warships',
  'techsResearched',
] as const;

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

/** Deterministic PRNG used when the trainer is run with --seed. */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function summarizeContestants(options: TrainerOptions, games: GameSummary[]): ContestantSummary[] {
  return options.contestants.map((contestant) => {
    const finalMetrics: TrainerMetrics[] = [];
    const diplomacy: TreatyEventCounts = {
      warsDeclared: 0,
      treatiesFormed: 0,
      treatiesBroken: 0,
      failedActions: 0,
    };
    let wins = 0;
    let gamesPlayed = 0;

    for (const game of games) {
      let played = false;
      for (const slot of game.slots) {
        if (slot.contestant !== contestant.name) continue;
        played = true;
        const metrics = game.finalMetrics[String(slot.playerId)];
        if (metrics) finalMetrics.push(metrics);
      }
      if (played) gamesPlayed++;
      if (game.winner?.contestant === contestant.name) wins++;
      const events = game.treatyEvents[contestant.name];
      if (events) {
        diplomacy.warsDeclared += events.warsDeclared;
        diplomacy.treatiesFormed += events.treatiesFormed;
        diplomacy.treatiesBroken += events.treatiesBroken;
        diplomacy.failedActions += events.failedActions;
      }
    }

    const avgFinal = {} as ContestantSummary['avgFinal'];
    for (const key of FINAL_METRIC_KEYS) {
      avgFinal[key] = average(finalMetrics.map((m) => m[key]));
    }

    return {
      name: contestant.name,
      games: gamesPlayed,
      wins,
      winRate: gamesPlayed > 0 ? Math.round((wins / gamesPlayed) * 1000) / 1000 : 0,
      diplomacy,
      avgFinal,
    };
  });
}

export async function runTrainer(options: TrainerOptions): Promise<TrainerResults> {
  if (options.contestants.length === 0) {
    throw new Error('At least one contestant is required');
  }
  if (options.players < 2) {
    throw new Error('Trainer requires at least 2 players');
  }
  if (options.replayDir) {
    fs.mkdirSync(options.replayDir, { recursive: true });
  }

  const games: GameSummary[] = [];

  for (let gameIndex = 0; gameIndex < options.games; gameIndex++) {
    const originalRandom = Math.random;
    if (options.seed != null) {
      Math.random = createSeededRandom(options.seed + gameIndex * 1000003);
    }
    await generateGalaxy(
      options.stars,
      options.players,
      undefined,
      undefined,
      options.galaxyAge,
      options.avgPlanetsPerStar
    );
    const createdPlayers = await PlayersRepo.getAll();
    await initializeGalaxyPlayers(createdPlayers, { grantDefense: true });

    const configByPlayerId = new Map<number, AiConfig>();
    const slots: PlayerSlot[] = createdPlayers.map((player, index) => {
      const contestant = options.contestants[(index + gameIndex) % options.contestants.length];
      configByPlayerId.set(
        player.id,
        contestant.difficulty
          ? resolveDifficultyConfig(contestant.difficulty, contestant.config)
          : resolveAiConfig(contestant.config)
      );
      return { slot: index, playerId: player.id, contestant: contestant.name };
    });
    const contestantByPlayerId = new Map(slots.map((s) => [s.playerId, s.contestant]));
    const treatyEvents: Record<string, TreatyEventCounts> = {};
    for (const contestant of options.contestants) {
      treatyEvents[contestant.name] = {
        warsDeclared: 0,
        treatiesFormed: 0,
        treatiesBroken: 0,
        failedActions: 0,
      };
    }

    const replays: unknown[] = [];
    if (options.replayDir) {
      replays.push(await buildGameSnapshot());
    }

    let lastMetrics = await collectMetrics(createdPlayers);
    let turnsPlayed = 0;
    let victory = await checkVictory();

    for (let turn = 1; turn <= options.turns && !victory.gameOver; turn++) {
      const result = await executeNextTurn(createdPlayers[0].id, {
        allAi: true,
        aiConfigForPlayer: (player) => configByPlayerId.get(player.id) ?? resolveAiConfig(),
        onAiActionApplied: (playerId, action, actionResult) => {
          if (action.type !== 'offerTreaty' && action.type !== 'breakTreaty') return;
          const contestantName = contestantByPlayerId.get(playerId);
          if (!contestantName) return;
          const counts = treatyEvents[contestantName];
          if (!counts) return;
          if (action.type === 'offerTreaty') {
            const data = actionResult?.ok ? actionResult.data : null;
            const accepted =
              data !== null &&
              typeof data === 'object' &&
              'accepted' in data &&
              Boolean((data as { accepted?: unknown }).accepted);
            if (accepted) {
              if (action.treatyType === 'war') counts.warsDeclared++;
              else counts.treatiesFormed++;
            } else {
              counts.failedActions++;
            }
          } else if (actionResult?.ok) {
            counts.treatiesBroken++;
          } else {
            counts.failedActions++;
          }
        },
      });
      turnsPlayed = turn;
      const currentPlayers = await PlayersRepo.getAll();
      lastMetrics = await collectMetrics(currentPlayers);
      victory = await checkVictory();
      if (options.replayDir) {
        replays.push(await buildGameSnapshot());
      }
      void result;
    }

    let winner: GameSummary['winner'] = null;
    if (victory.gameOver && victory.winnerId != null) {
      const slot = slots.find((s) => s.playerId === victory.winnerId);
      if (slot) {
        winner = {
          contestant: slot.contestant,
          playerId: victory.winnerId,
          playerName: victory.winnerName ?? '',
          victoryType: victory.victoryType ?? 'unknown',
        };
      }
    }

    const summary: GameSummary = {
      game: gameIndex + 1,
      turnsPlayed,
      endedByVictory: victory.gameOver,
      winner,
      slots,
      finalMetrics: lastMetrics,
      treatyEvents,
    };

    if (options.replayDir) {
      const replayFile = path.join(options.replayDir, `game-${gameIndex + 1}.replay.json`);
      fs.writeFileSync(replayFile, JSON.stringify(replays));
      summary.replayFile = replayFile;
    }

    games.push(summary);
    Math.random = originalRandom;
  }

  return {
    options: {
      games: options.games,
      turns: options.turns,
      players: options.players,
      stars: options.stars,
      galaxyAge: options.galaxyAge,
      avgPlanetsPerStar: options.avgPlanetsPerStar,
      replayDir: options.replayDir,
      outFile: options.outFile,
      seed: options.seed,
      contestants: options.contestants.map((c) => ({
        name: c.name,
        difficulty: c.difficulty,
        config: c.config,
      })),
    },
    games,
    contestants: summarizeContestants(options, games),
  };
}
