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

  it('breaks a non-aggression treaty when its type is passed', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    const beforeStanding = await DiplomaticStatesRepo.getStanding(1, 2);

    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'non_aggression' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().penalty).toBeLessThan(0);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBeLessThan(beforeStanding);
  });

  it('breaks an alliance treaty with its higher penalty', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    const beforeStanding = await DiplomaticStatesRepo.getStanding(1, 2);

    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'alliance' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().penalty).toBe(-25);
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(beforeStanding - 25);
  });

  it('breaks a trade-only agreement for five standing when passed trade', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'trade', 1, 1);
    const before = await DiplomaticStatesRepo.getStanding(1, 2);
    const reverse = await DiplomaticStatesRepo.getStanding(2, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'trade' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().penalty).toBe(-5);
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(before - 5);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(reverse);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
  });

  it('breaks trade while preserving the main treaty', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    await TreatiesRepo.createOrReplace(1, 2, 'trade', 1, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'trade' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().penalty).toBe(-5);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      treatyType: 'non_aggression',
      tradeActive: false,
    });
  });

  it('breaks the main treaty while preserving trade', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'alliance', 1, 1);
    await TreatiesRepo.createOrReplace(1, 2, 'trade', 1, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'alliance' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().penalty).toBe(-25);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      treatyType: 'trade',
      tradeActive: true,
    });
  });

  it('requires treatyType', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('treatyType');
  });

  it('rejects invalid treatyType', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'banana' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('treatyType');
  });

  it('rejects when the requested treaty type is not active', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'alliance' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('No active alliance treaty');
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      treatyType: 'non_aggression',
    });
  });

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
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'war' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('War treaty cannot be broken');
  });

  it('rejects when no treaty exists', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'peace' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('No active treaty');
  });

  it('rejects when player tries to break a treaty with themselves', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 1, treatyType: 'peace' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('yourself');
  });

  it('rejects when player does not exist', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 999, opponentId: 2, treatyType: 'peace' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().message).toContain('Player not found');
  });

  it('rejects when opponent does not exist', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'peace', 1, 1);
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 999, treatyType: 'peace' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns the penalty value in the response', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'ceasefire', 1, 1);
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'ceasefire' },
    });
    expect(res.statusCode).toBe(200);
    expect(typeof res.json().penalty).toBe('number');
  });
});
