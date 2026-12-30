import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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

vi.mock('../galaxy/generator.js', () => ({ generateGalaxy: vi.fn() }));

import { pool } from '../db/connection.js';
import { PlayersRepo, seedMinimalGame } from './integrationFixtures.js';
import { sendGift } from '../services/sendGift.js';
import { offerTreaty } from '../services/offerTreaty.js';
import { storeResearch } from '../services/storeResearch.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';

describe('Sociology server integration', () => {
  beforeEach(async () => {
    currentPool = createTestDb();
    await seedMinimalGame();
    await pool.execute('UPDATE players SET credits = 5000, diplomacy_enabled = 0');
  });

  afterEach(async () => {
    await currentPool.close();
  });

  it('gates peaceful action initiation until Sociology level 1', async () => {
    const blocked = await sendGift(1, 2, { credits: 100, techIds: [], planetIds: [] });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.status).toBe(403);

    const blockedTreaty = await offerTreaty(1, 2, 'non_aggression');
    expect(blockedTreaty.ok).toBe(false);

    const war = await offerTreaty(1, 2, 'war');
    expect(war.ok).toBe(true);

    await PlayersRepo.updateColumnForOwner(1, 1, 'diplomacy_enabled', 1);
    const allowed = await sendGift(1, 2, { credits: 100, techIds: [], planetIds: [] });
    expect(allowed.ok).toBe(true);
  });

  it('allows receiving offers without Sociology on the recipient', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'diplomacy_enabled', 1);
    await DiplomaticStatesRepo.modifyStanding(2, 1, 100);
    await PlayersRepo.updateColumnForOwner(1, 1, 'turn', 5);

    const result = await offerTreaty(1, 2, 'non_aggression');
    expect(result.ok).toBe(true);
  });

  it('persists sociology research allocation', async () => {
    const result = await storeResearch(1, {
      allocation: {
        industry: 20,
        research: 20,
        defense: 20,
        planetology: 20,
        propulsion: 10,
        sociology: 10,
      },
      researchFocus: 'sociology',
    });
    expect(result.ok).toBe(true);
    const allocation = await PlayerResearchAllocationRepo.getPlayerAllocation(1);
    expect(allocation.sociology).toBe(10);
    expect(allocation.focus).toBe('sociology');
  });
});
