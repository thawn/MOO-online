import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import type { FastifyInstance } from 'fastify';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

function setupApp(): Promise<FastifyInstance> {
  return buildApp() as unknown as Promise<FastifyInstance>;
}

describe('POST /api/break_treaty', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await setupApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
    currentPool.close();
  });

  it('successfully breaks a non-aggression treaty and applies penalty', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    const beforeStanding = await DiplomaticStatesRepo.getStanding(1, 2);

    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2 },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.penalty).toBeLessThan(0);

    const treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
    expect(treaty).toBeNull();

    const afterStanding = await DiplomaticStatesRepo.getStanding(1, 2);
    expect(afterStanding).toBeLessThan(beforeStanding);
  });

  it('successfully breaks an alliance treaty with higher penalty', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    const beforeStanding = await DiplomaticStatesRepo.getStanding(1, 2);

    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2 },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.penalty).toBeLessThan(0);

    const afterStanding = await DiplomaticStatesRepo.getStanding(1, 2);
    expect(afterStanding).toBeLessThan(beforeStanding);
  });

  it.each([
    { primary: false, explicit: false },
    { primary: false, explicit: true },
    { primary: true, explicit: true },
  ])(
    'charges five standing when breaking trade ($primary, $explicit)',
    async ({ primary, explicit }) => {
      if (primary) await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
      await TreatiesRepo.createOrReplace(1, 2, 'trade', 1, 1);
      const before = await DiplomaticStatesRepo.getStanding(1, 2);
      const reverse = await DiplomaticStatesRepo.getStanding(2, 1);
      const payload = {
        currentPlayer: 1,
        opponentId: 2,
        ...(explicit ? { treatyType: 'trade' } : {}),
      };
      const res = await app.inject({ method: 'POST', url: '/api/break_treaty', payload });
      expect(res.statusCode).toBe(200);
      expect(res.json().penalty).toBe(-5);
      expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(before - 5);
      expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(reverse);
      if (primary) {
        expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
          treatyType: 'non_aggression',
          tradeActive: false,
        });
      } else {
        expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
      }
      const retry = await app.inject({ method: 'POST', url: '/api/break_treaty', payload });
      expect(retry.statusCode).toBe(400);
      expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(before - 5);
    }
  );

  it('charges the trade penalty in addition to the war declaration penalty', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    await TreatiesRepo.createOrReplace(1, 2, 'trade', 1, 1);
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'war' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().accepted).toBe(true);
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(-30);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      treatyType: 'war',
      tradeActive: false,
    });
  });

  it('rejects breaking a war treaty', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'war', 1, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2 },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('War treaty cannot be broken');
  });

  it('rejects when no treaty exists', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2 },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('No active treaty');
  });

  it('rejects when player tries to break treaty with themselves', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 1 },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('yourself');
  });

  it('rejects when player does not exist', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 999, opponentId: 2 },
    });

    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body).message).toContain('Player not found');
  });

  it('rejects when opponent does not exist', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'peace', 1, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 999 },
    });

    expect(res.statusCode).toBe(404);
  });

  it('returns the penalty value in the response', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'ceasefire', 1, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2 },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(typeof body.penalty).toBe('number');
  });
});
