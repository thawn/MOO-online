/**
 * Integration tests for the combat arena generator.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb } from '../../__tests__/testDb.js';
import {
  PlanetsRepo,
  StarsRepo,
  PlayersRepo,
} from '../../__tests__/integrationFixtures.js';
import { generateCombatArena } from '../combatArena.js';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../../db/connection.js', () => ({
  get pool() { return currentPool; },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(
      `DELETE FROM sqlite_sequence WHERE name = '${tableName}'`,
    );
  },
}));

describe('generateCombatArena', () => {
  beforeEach(() => {
    currentPool = createTestDb();
  });

  it('creates a single star at center', async () => {
    await generateCombatArena(2);
    const stars = await StarsRepo.getAll();
    expect(stars.length).toBe(1);
    expect(stars[0].x).toBe(0.5);
    expect(stars[0].y).toBe(0.5);
  });

  it('creates planets for 2 players plus 2 neutrals', async () => {
    await generateCombatArena(2);
    const [star] = await StarsRepo.getAll();
    const planets = await PlanetsRepo.getByStarId(star.id);
    expect(planets.length).toBe(4);
  });

  it('assigns homeworld planets to players', async () => {
    await generateCombatArena(2);
    const [star] = await StarsRepo.getAll();
    const planets = await PlanetsRepo.getByStarId(star.id);
    const owned = planets.filter((p) => p.owner_id !== null);
    expect(owned.length).toBe(2);
    for (const p of owned) {
      expect(p.owner_id).toBeGreaterThan(0);
    }
  });

  it('leaves contested planets unowned', async () => {
    await generateCombatArena(2);
    const [star] = await StarsRepo.getAll();
    const planets = await PlanetsRepo.getByStarId(star.id);
    const neutrals = planets.filter((p) => p.owner_id === null);
    expect(neutrals.length).toBe(2);
  });

  it('creates the correct number of players', async () => {
    await generateCombatArena(3);
    const players = await PlayersRepo.getAll();
    expect(players.length).toBe(3);
  });

  it('all planets are terran medium', async () => {
    await generateCombatArena(2);
    const [star] = await StarsRepo.getAll();
    const planets = await PlanetsRepo.getByStarId(star.id);
    for (const p of planets) {
      expect(p.environment).toBe('terran');
      expect(p.size).toBe('medium');
    }
  });

  it('all planets have defense 0.5', async () => {
    await generateCombatArena(2);
    const [star] = await StarsRepo.getAll();
    const planets = await PlanetsRepo.getByStarId(star.id);
    for (const p of planets) {
      expect(p.defense).toBe(0.5);
    }
  });

  it('marks star as explored for each player', async () => {
    await generateCombatArena(2);
    const players = await PlayersRepo.getAll();
    for (const player of players) {
      const { ExploredStarsRepo } = await import('../../db/repositories/ExploredStarsRepo.js');
      const explored = await ExploredStarsRepo.getByPlayer(player.id);
      expect(explored.length).toBe(1);
    }
  });

  it('returns first player ID', async () => {
    const playerId = await generateCombatArena(2);
    expect(playerId).toBeGreaterThanOrEqual(1);
  });
});
