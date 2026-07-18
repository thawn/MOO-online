import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame, PlayersRepo } from './integrationFixtures.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import type { FastifyInstance } from 'fastify';

// ----------------------------------------------------------------
// Shared mutable pool
// ----------------------------------------------------------------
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

// Helper: seed different level-2 techs for each player
async function setupTradeTechs() {
  const allTechs = await TechRepo.getAll();
  const level2Techs = allTechs.filter((t) => t.level === 2);

  const mid = Math.ceil(level2Techs.length / 2);
  const p1Only = level2Techs.slice(0, mid);
  const p2Only = level2Techs.slice(mid);

  for (const t of p1Only) {
    await PlayerTechsRepo.addTech(1, t.id);
  }
  for (const t of p2Only) {
    await PlayerTechsRepo.addTech(2, t.id);
  }

  // Establish diplomatic contact with standing 50
  await DiplomaticStatesRepo.modifyStanding(1, 2, 50);

  return { p1Only, p2Only };
}

// Helper: get player game data
async function getPlayerGameData(app: Awaited<ReturnType<typeof setupApp>>, playerId: number) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/get_player_game_data',
    payload: { currentPlayer: playerId },
  });
  expect(res.statusCode).toBe(200);
  return JSON.parse(res.body);
}

function findDiplo(
  body: {
    diplomaticStates: Array<{
      opponentId: number;
      standing: number;
      state: string;
      techsShared: number[];
    }>;
  },
  opponentId: number
) {
  return (
    body.diplomaticStates?.find((d: { opponentId: number }) => d.opponentId === opponentId) ?? null
  );
}

describe('Trade Technology', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await setupApp();
    await seedMinimalGame();
    await setupTradeTechs();
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('executes an accepted trade with positive standing delta', async () => {
    const { p1Only, p2Only } = await setupTradeTechs();
    const offered = p1Only[0];
    const wanted = p2Only[0];

    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: wanted.id,
        techIdOffered: offered.id,
        creditAmount: 0,
      },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.accepted).toBe(true);
    expect(body.techRequested).toBe(wanted.name);
    expect(body.techOffered).toBe(offered.name);
    expect(body.standingDelta).toBeGreaterThanOrEqual(0);

    const p1Techs = await PlayerTechsRepo.getPlayerTechs(1);
    expect(p1Techs).toContain(wanted.id);

    const p2Techs = await PlayerTechsRepo.getPlayerTechs(2);
    expect(p2Techs).toContain(offered.id);

    const standing = await DiplomaticStatesRepo.getStanding(1, 2);
    expect(standing).toBeGreaterThan(50);
  });

  it('rejects trade when at war (standing < -30)', async () => {
    await setupTradeTechs();
    // Set standing to -40 (war) — after setupTradeTechs
    await currentPool.execute(
      'UPDATE player_diplomatic_states SET standing_score = -40 WHERE player_id = 1 AND opponent_id = 2'
    );
    const allTechs = await TechRepo.getAll();
    const p1TechIds = await PlayerTechsRepo.getPlayerTechs(1);
    const p2TechIds = await PlayerTechsRepo.getPlayerTechs(2);
    const p1Only =
      allTechs.find((t) => p1TechIds.includes(t.id) && !p2TechIds.includes(t.id) && t.level > 1) ??
      allTechs[0];
    const p2Only =
      allTechs.find((t) => p2TechIds.includes(t.id) && !p1TechIds.includes(t.id) && t.level > 1) ??
      allTechs[1];

    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: p2Only.id,
        techIdOffered: p1Only.id,
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects trade when player does not own offered tech', async () => {
    const { p2Only } = await setupTradeTechs();
    // Use a valid tech ID that P1 doesn't own — P2's tech
    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: p2Only[0].id,
        techIdOffered: p2Only[1]?.id ?? p2Only[0].id,
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it('rejects trade when opponent does not own wanted tech', async () => {
    const { p1Only } = await setupTradeTechs();
    // Use a valid tech ID that P2 doesn't own — P1's tech
    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: p1Only[1]?.id ?? p1Only[0].id,
        techIdOffered: p1Only[0].id,
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it('rejects trade for same tech', async () => {
    const { p1Only } = await setupTradeTechs();

    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: p1Only[0].id,
        techIdOffered: p1Only[0].id,
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects trade when tech already shared', async () => {
    const { p1Only, p2Only } = await setupTradeTechs();
    await DiplomaticStatesRepo.markTechShared(1, 2, p1Only[0].id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: p2Only[0].id,
        techIdOffered: p1Only[0].id,
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('enforces max credit sweetener (half of asked tech cost)', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 10000);
    const { p1Only, p2Only } = await setupTradeTechs();
    const maxCredits = Math.floor(p2Only[0].cost / 2);

    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: p2Only[0].id,
        techIdOffered: p1Only[0].id,
        creditAmount: maxCredits + 1,
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('marks both techs as shared in diplomatic state', async () => {
    const { p1Only, p2Only } = await setupTradeTechs();
    const offered = p1Only[0];
    const wanted = p2Only[0];

    await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: wanted.id,
        techIdOffered: offered.id,
      },
    });

    const gameData = await getPlayerGameData(app, 1);
    const diplo = findDiplo(gameData, 2);
    expect(diplo).toBeDefined();
    expect(diplo!.techsShared).toContain(wanted.id);
    expect(diplo!.techsShared).toContain(offered.id);
  });

  it('rejects trade when player already owns wanted tech', async () => {
    const { p1Only } = await setupTradeTechs();
    // P1 already owns p1Only[0], so trying to "want" it from P2 should fail
    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: p1Only[0].id,
        techIdOffered: p1Only[1]?.id ?? p1Only[0].id,
      },
    });
    // Either 400 (already own) or 403 (opponent doesn't own it)
    expect([400, 403]).toContain(res.statusCode);
  });
});
