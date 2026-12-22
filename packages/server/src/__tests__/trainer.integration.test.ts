import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestDb } from './testDb.js';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

vi.mock('sharp', () => ({
  default: () => ({
    ensureAlpha: () => ({
      raw: () => ({
        toBuffer: () => Promise.reject(new Error('no image')),
      }),
    }),
  }),
}));

const { runTrainer } = await import('../trainer/runner.js');

describe('runTrainer', () => {
  beforeEach(() => {
    currentPool = createTestDb();
  });

  afterEach(() => {
    currentPool?.close();
  });

  it('runs all-AI games, rotates contestants, writes replays, and aggregates stats', async () => {
    const replayDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mooo-trainer-'));
    try {
      const results = await runTrainer({
        contestants: [
          { name: 'baseline', config: {} },
          { name: 'aggressive', difficulty: 'hard', config: { military: { aggression: 2 } } },
        ],
        games: 2,
        turns: 2,
        players: 2,
        stars: 10,
        galaxyAge: 'average',
        avgPlanetsPerStar: 5,
        replayDir,
        outFile: null,
        seed: null,
      });

      expect(results.games).toHaveLength(2);
      expect(results.games[0].turnsPlayed).toBe(2);
      expect(results.games[0].endedByVictory).toBe(false);
      expect(results.games[0].treatyEvents.baseline).toEqual({
        warsDeclared: expect.any(Number),
        treatiesFormed: expect.any(Number),
        treatiesBroken: expect.any(Number),
        failedActions: expect.any(Number),
      });
      expect(results.games[0].slots.map((s) => s.contestant)).toEqual(['baseline', 'aggressive']);
      expect(results.games[1].slots.map((s) => s.contestant)).toEqual(['aggressive', 'baseline']);

      for (const game of results.games) {
        expect(game.slots).toHaveLength(2);
        for (const slot of game.slots) {
          const metrics = game.finalMetrics[String(slot.playerId)];
          expect(metrics).toBeDefined();
          expect(metrics.turn).toBeGreaterThanOrEqual(2);
          expect(metrics.ownedPlanets).toBeGreaterThan(0);
          expect(metrics.population).toBeGreaterThan(0);
          expect(metrics.totalShips).toBeGreaterThan(0);
        }
        expect(game.replayFile).toBeDefined();
        const replay = JSON.parse(fs.readFileSync(game.replayFile!, 'utf8')) as unknown[];
        expect(replay).toHaveLength(3);
      }

      expect(results.contestants.map((c) => c.name)).toEqual(['baseline', 'aggressive']);
      expect(results.options.contestants[1].difficulty).toBe('hard');
      for (const contestant of results.contestants) {
        expect(contestant.games).toBe(2);
        expect(contestant.avgFinal.ownedPlanets).toBeGreaterThan(0);
        expect(contestant.avgFinal.gdp).toBeGreaterThan(0);
        expect(contestant.diplomacy.warsDeclared).toBeGreaterThanOrEqual(0);
      }
    } finally {
      fs.rmSync(replayDir, { recursive: true, force: true });
    }
  });

  it('produces identical results for the same seed', async () => {
    const options = {
      contestants: [
        { name: 'a', config: {} },
        { name: 'b', config: {} },
      ],
      games: 1,
      turns: 2,
      players: 2,
      stars: 10,
      galaxyAge: 'average',
      avgPlanetsPerStar: 5,
      replayDir: null,
      outFile: null,
      seed: 12345,
    };
    const first = await runTrainer(options);
    const second = await runTrainer(options);
    expect(first.games[0].finalMetrics).toEqual(second.games[0].finalMetrics);
    expect(first.games[0].treatyEvents).toEqual(second.games[0].treatyEvents);
  });
});
