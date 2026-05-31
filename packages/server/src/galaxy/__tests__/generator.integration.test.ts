/**
 * Integration tests for generateGalaxy().
 *
 * Uses an in-memory SQLite pool (same shim as routes integration tests) and
 * mocks sharp so no PNG file is required.  The galaxy helpers themselves are
 * real; only I/O is replaced.
 *
 * The "every star has at least one planet" invariant is enforced by
 * samplePlanetCount() in galaxyHelpers.ts and unit-tested there directly.
 * These integration tests confirm the full pipeline wires up correctly.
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

// Import generator AFTER mocks are hoisted
const { generateGalaxy } = await import('../generator.js');
const { StarsRepo }   = await import('../../db/repositories/StarsRepo.js');
const { PlanetsRepo } = await import('../../db/repositories/PlanetsRepo.js');

// ----------------------------------------------------------------

describe('generateGalaxy', () => {
  beforeEach(() => {
    currentPool = createTestDb();
  });

  afterEach(() => {
    currentPool?.close();
  });

  it('every star has at least one planet', async () => {
    await generateGalaxy(10, 2);

    const stars = await StarsRepo.getAll();
    expect(stars).toHaveLength(10);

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
    await generateGalaxy(10, 3);

    const stars = await StarsRepo.getAll();
    for (const star of stars.slice(0, 3)) {
      expect(star.type, `starting star "${star.name}" should be yellow`).toBe('yellow');
    }
  });
});
