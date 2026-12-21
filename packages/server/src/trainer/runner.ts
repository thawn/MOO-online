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

function summarizeContestants(options: TrainerOptions, games: GameSummary[]): ContestantSummary[] {
  return options.contestants.map((contestant) => {
    const finalMetrics: TrainerMetrics[] = [];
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
    };

    if (options.replayDir) {
      const replayFile = path.join(options.replayDir, `game-${gameIndex + 1}.replay.json`);
      fs.writeFileSync(replayFile, JSON.stringify(replays));
      summary.replayFile = replayFile;
    }

    games.push(summary);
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
