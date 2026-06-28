import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() { return currentPool; },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(
      `DELETE FROM sqlite_sequence WHERE name = '${tableName}'`,
    );
  },
}));

vi.mock('../galaxy/generator.js', () => ({ generateGalaxy: vi.fn() }));

import { PlayersRepo } from './integrationFixtures.js';
import { setEmpireFocus } from '../services/setEmpireFocus.js';

describe('setEmpireFocus service', () => {
  beforeEach(async () => {
    currentPool = createTestDb();
  });

  afterEach(async () => {
    await currentPool.close();
  });

  it('sets empire focus for an existing player', async () => {
    await PlayersRepo.createPlayers(1);

    const result = await setEmpireFocus(1, 'military');

    expect(result.ok).toBe(true);
  });

  it('returns failure for non-existent player', async () => {
    const result = await setEmpireFocus(999, 'military');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.message).toContain('999');
    }
  });
});
