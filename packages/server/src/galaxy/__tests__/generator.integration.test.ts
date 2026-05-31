/**
 * Integration tests for generateGalaxy().
 *
 * Uses an in-memory SQLite pool (same shim as routes integration tests) and
 * mocks sharp so no PNG file is required.  The galaxy helpers themselves are
 * real; only I/O is replaced.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from '../../__tests__/testDb.js';

// ----------------------------------------------------------------
// In-memory DB — reassigned per test
// ----------------------------------------------------------------
let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../../db/connection.js', () => ({
  get pool() { return currentPool; },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(
      `DELETE FROM sqlite_sequence WHERE name = '${tableName}'`,
    );
  },
}));

// Mock sharp so the generator falls through to the "no image" code path
// (flat grey pixel, uniform probability weighting).
vi.mock('sharp', () => ({
  default: () => ({
    ensureAlpha: () => ({
      raw: () => ({
        toBuffer: () => Promise.reject(new Error('no image')),
      }),
    }),
  }),
}));

// galaxyHelpers is mocked so we can control poissonSample while keeping all
// other helpers real.
vi.mock('../galaxyHelpers.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../galaxyHelpers.js')>();
  return { ...real, poissonSample: vi.fn(real.poissonSample) };
});

// Import generator AFTER mocks are hoisted
const { generateGalaxy } = await import('../generator.js');
const { StarsRepo }   = await import('../../db/repositories/StarsRepo.js');
const { PlanetsRepo } = await import('../../db/repositories/PlanetsRepo.js');
const { poissonSample } = await import('../galaxyHelpers.js');

// ----------------------------------------------------------------

describe('generateGalaxy', () => {
  beforeEach(() => {
    currentPool = createTestDb();
    vi.mocked(poissonSample).mockRestore?.();
  });

  afterEach(() => {
    currentPool?.close();
  });

  it('every star has at least one planet', async () => {
    const numStars = 10;
    const numPlayers = 2;
    await generateGalaxy(numStars, numPlayers);

    const stars = await StarsRepo.getAll();
    expect(stars).toHaveLength(numStars);

    for (const star of stars) {
      const planets = await PlanetsRepo.getByStarId(star.id);
      expect(planets.length, `star "${star.name}" (id ${star.id}) has no planets`).toBeGreaterThanOrEqual(1);
    }
  });

  it('every star has at least one planet even when poissonSample returns 0', async () => {
    vi.mocked(poissonSample).mockReturnValue(0);

    await generateGalaxy(5, 2);

    const stars = await StarsRepo.getAll();
    expect(stars.length).toBeGreaterThan(0);

    for (const star of stars) {
      const planets = await PlanetsRepo.getByStarId(star.id);
      expect(planets.length, `star "${star.name}" (id ${star.id}) has no planets`).toBeGreaterThanOrEqual(1);
    }
  });

  it('returns the id of the first player', async () => {
    const playerId = await generateGalaxy(5, 2);
    expect(typeof playerId).toBe('number');
    expect(playerId).toBeGreaterThan(0);
  });

  it('first numPlayers stars are yellow (homeworld systems)', async () => {
    const numPlayers = 3;
    await generateGalaxy(10, numPlayers);

    const stars = await StarsRepo.getAll();
    const firstStars = stars.slice(0, numPlayers);
    for (const star of firstStars) {
      expect(star.type, `starting star "${star.name}" should be yellow`).toBe('yellow');
    }
  });
});
