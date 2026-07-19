import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame, PlayersRepo } from './integrationFixtures.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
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

describe('POST /api/send_credits', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await setupApp();
    await seedMinimalGame();
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 5000);
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 2000);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('successfully sends credits and updates standing', async () => {
    await DiplomaticStatesRepo.modifyStanding(1, 2, 50);

    const res = await app.inject({
      method: 'POST',
      url: '/api/send_credits',
      payload: { currentPlayer: 1, opponentId: 2, amount: 500 },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.message).toContain('credits sent');
    expect(body.creditsRemaining).toBe(4500);
    expect(body.standingDelta).toBeGreaterThan(0);

    const sender = await PlayersRepo.getById(1);
    expect(sender!.credits).toBeCloseTo(4500);

    const recipient = await PlayersRepo.getById(2);
    expect(recipient!.credits).toBeCloseTo(2500);
  });

  it('rejects with invalid amount (zero)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/send_credits',
      payload: { currentPlayer: 1, opponentId: 2, amount: 0 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('positive integer');
  });

  it('rejects with invalid amount (negative)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/send_credits',
      payload: { currentPlayer: 1, opponentId: 2, amount: -100 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('positive integer');
  });

  it('rejects when amount exceeds player balance', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 100);
    const res = await app.inject({
      method: 'POST',
      url: '/api/send_credits',
      payload: { currentPlayer: 1, opponentId: 2, amount: 500 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('Maximum transfer');
  });

  it('rejects when amount exceeds maximum transfer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/send_credits',
      payload: { currentPlayer: 1, opponentId: 2, amount: 6000 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('Maximum transfer');
  });

  it('rejects when sending to defeated player', async () => {
    await PlayersRepo.updateColumnForOwner(2, 2, 'status', 'defeated');
    const res = await app.inject({
      method: 'POST',
      url: '/api/send_credits',
      payload: { currentPlayer: 1, opponentId: 2, amount: 100 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('defeated');
  });

  it('returns correct standingDelta in response', async () => {
    await DiplomaticStatesRepo.modifyStanding(1, 2, 50);
    const beforeStanding = await DiplomaticStatesRepo.getStanding(2, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/send_credits',
      payload: { currentPlayer: 1, opponentId: 2, amount: 500 },
    });
    expect(res.statusCode).toBe(200);

    const afterStanding = await DiplomaticStatesRepo.getStanding(2, 1);
    const body = JSON.parse(res.body);
    expect(afterStanding - beforeStanding).toBeCloseTo(body.standingDelta);
  });

  it('sets standingImprovedTurn on treaty record', async () => {
    const { TreatiesRepo } = await import('../db/repositories/TreatiesRepo.js');
    await DiplomaticStatesRepo.modifyStanding(1, 2, 50);

    await app.inject({
      method: 'POST',
      url: '/api/send_credits',
      payload: { currentPlayer: 1, opponentId: 2, amount: 200 },
    });

    const improvedTurn = await TreatiesRepo.getStandingImprovedTurn(1, 2);
    expect(improvedTurn).toBeGreaterThan(0);
  });

  it('rejects missing amount field', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/send_credits',
      payload: { currentPlayer: 1, opponentId: 2 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns standingDelta of 0 when opponent has no income', async () => {
    await DiplomaticStatesRepo.modifyStanding(1, 2, 50);
    await currentPool.execute('DELETE FROM planets WHERE owner_id = 2');

    const res = await app.inject({
      method: 'POST',
      url: '/api/send_credits',
      payload: { currentPlayer: 1, opponentId: 2, amount: 500 },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.standingDelta).toBe(0);
  });
});
