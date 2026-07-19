import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayersRepo } from './integrationFixtures.js';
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

describe('POST /api/share_tech', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;
  let techIdForPlayer1: number;
  let techIdForPlayer2: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await setupApp();
    await seedMinimalGame();
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 5000);

    const allTechs = await TechRepo.getAll();
    const level2Techs = allTechs.filter((t) => t.level === 2);

    techIdForPlayer1 = level2Techs[0].id;
    techIdForPlayer2 = level2Techs[1].id;

    await PlayerTechsRepo.addTech(1, techIdForPlayer1);
    await PlayerTechsRepo.addTech(2, techIdForPlayer2);

    await DiplomaticStatesRepo.modifyStanding(1, 2, 50);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('successfully shares a tech and updates recipient techs', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: techIdForPlayer1 },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.standingDelta).toBeGreaterThan(0);

    const recipientTechs = await PlayerTechsRepo.getPlayerTechs(2);
    expect(recipientTechs).toContain(techIdForPlayer1);

    const alreadyShared = await DiplomaticStatesRepo.hasSharedTech(1, 2, techIdForPlayer1);
    expect(alreadyShared).toBe(true);
  });

  it('applies standing delta to recipient toward sharer', async () => {
    const beforeStanding = await DiplomaticStatesRepo.getStanding(2, 1);

    await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: techIdForPlayer1 },
    });

    const afterStanding = await DiplomaticStatesRepo.getStanding(2, 1);
    expect(afterStanding).toBeGreaterThan(beforeStanding);
  });

  it('sets standingImprovedTurn on treaty record', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: techIdForPlayer1 },
    });

    const improvedTurn = await TreatiesRepo.getStandingImprovedTurn(1, 2);
    expect(improvedTurn).toBeGreaterThan(0);
  });

  it('rejects when player does not own the tech', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: techIdForPlayer2 },
    });
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).message).toContain('do not own');
  });

  it('rejects when opponent already has the tech', async () => {
    await PlayerTechsRepo.addTech(2, techIdForPlayer1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: techIdForPlayer1 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('already has');
  });

  it('rejects when tech was already shared', async () => {
    let res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: techIdForPlayer1 },
    });
    expect(res.statusCode).toBe(200);

    res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: techIdForPlayer1 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('already been shared');
  });

  it('rejects when sharing with defeated player', async () => {
    await PlayersRepo.updateColumnForOwner(2, 2, 'status', 'defeated');

    const res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: techIdForPlayer1 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('defeated');
  });

  it('rejects when tech does not exist', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: 99999 },
    });
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body).message).toContain('not found');
  });

  it('rejects when player does not exist', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 999, opponentId: 2, techId: techIdForPlayer1 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('rejects with invalid request body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: 0 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns tech name and standing delta in response', async () => {
    const allTechs = await TechRepo.getAll();
    const sharedTech = allTechs.find((t) => t.id === techIdForPlayer1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: techIdForPlayer1 },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.techName).toBe(sharedTech!.name);
    expect(typeof body.standingDelta).toBe('number');
  });

  it('can share techs in both directions (different techs)', async () => {
    let res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 1, opponentId: 2, techId: techIdForPlayer1 },
    });
    expect(res.statusCode).toBe(200);

    res = await app.inject({
      method: 'POST',
      url: '/api/share_tech',
      payload: { currentPlayer: 2, opponentId: 1, techId: techIdForPlayer2 },
    });
    expect(res.statusCode).toBe(200);

    const p1Techs = await PlayerTechsRepo.getPlayerTechs(1);
    const p2Techs = await PlayerTechsRepo.getPlayerTechs(2);
    expect(p1Techs).toContain(techIdForPlayer2);
    expect(p2Techs).toContain(techIdForPlayer1);
  });
});
