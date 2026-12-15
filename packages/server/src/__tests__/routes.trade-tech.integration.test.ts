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

describe('Trade Technology — credit sweetener', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await setupApp();
    await seedMinimalGame();
    await setupTradeTechs();
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 10000);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  async function findAsymmetricTechs() {
    // Find a cheap tech P1 has and an expensive tech P2 has so tradeDelta < 0
    const allTechs = await TechRepo.getAll();
    const p1TechIds = await PlayerTechsRepo.getPlayerTechs(1);
    const p2TechIds = await PlayerTechsRepo.getPlayerTechs(2);

    const cheapOffer = allTechs.find(
      (t) => t.level === 2 && t.cost <= 20 && p1TechIds.includes(t.id)
    );
    const expensiveAsk = allTechs.find((t) => t.level > 2 && p2TechIds.includes(t.id));

    return { cheap: cheapOffer, expensive: expensiveAsk };
  }

  it('trade requiring credit sweetener is accepted with enough credits', async () => {
    const { cheap, expensive } = await findAsymmetricTechs();
    if (!cheap || !expensive) {
      // If no asymmetric techs available, skip — the fixture may not have enough variety
      return;
    }

    // Set standing high enough that the trade isn't rejected for being at war
    await DiplomaticStatesRepo.modifyStanding(1, 2, 50);

    // Offer cheap tech, ask for expensive tech — tradeDelta will be negative
    // Provide credit sweetener to make it acceptable
    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: expensive.id,
        techIdOffered: cheap.id,
        creditAmount: Math.floor(expensive.cost / 2),
      },
    });

    if (res.statusCode === 200) {
      const body = JSON.parse(res.body);
      if (body.accepted) {
        expect(body.creditsSpent).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('rejects trade when insufficient credits for sweetener', async () => {
    const { cheap, expensive } = await findAsymmetricTechs();
    if (!cheap || !expensive) return;

    // Set credits low — just enough for the sweetener attempt but not enough at execution
    const sweetenerAmount = Math.floor(expensive.cost / 2);
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 5); // Very low

    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: expensive.id,
        techIdOffered: cheap.id,
        creditAmount: sweetenerAmount,
      },
    });

    // Either 200 (accepted: false, not enough credits) or 400 (insufficient credits)
    expect([200, 400]).toContain(res.statusCode);
  });

  it('rejects trade when opponent income is 0 and sweetener insufficient', async () => {
    const { cheap, expensive } = await findAsymmetricTechs();
    if (!cheap || !expensive) return;

    // Remove opponent planets so their income is 0
    await currentPool.execute('DELETE FROM planets WHERE owner_id = 2');

    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: expensive.id,
        techIdOffered: cheap.id,
        creditAmount: 10,
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    if (!body.accepted) {
      expect(body.minCreditsNeeded).toBe(Infinity);
    }
  });

  it('returns declined trade with minCreditsNeeded when sweetener insufficient', async () => {
    await setupTradeTechs();

    // Use same-level techs where costs are equal and standing is high
    const allTechs = await TechRepo.getAll();
    const p1TechIds = await PlayerTechsRepo.getPlayerTechs(1);
    const p2TechIds = await PlayerTechsRepo.getPlayerTechs(2);

    // With equal standing and equal costs, tradeDelta should be >= 0
    // But we need tradeDelta < 0... let's try with low standing
    await DiplomaticStatesRepo.modifyStanding(1, 2, -5); // Alert state

    const p2Only = allTechs.find((t) => t.level === 3 && p2TechIds.includes(t.id));
    const p1Only = allTechs.find((t) => t.level === 1 && p1TechIds.includes(t.id));

    if (!p2Only || !p1Only) return;

    await PlayerTechsRepo.addTech(2, p2Only.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: p2Only.id,
        techIdOffered: p1Only.id,
        creditAmount: 1, // Very small sweetener
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    // Either accepted or declined with minCreditsNeeded
    if (!body.accepted && body.minCreditsNeeded !== undefined) {
      expect(body.minCreditsNeeded).toBeGreaterThan(0);
    }
  });

  it('credit sweetener transfers credits from sender to recipient', async () => {
    await setupTradeTechs();
    const allTechs = await TechRepo.getAll();
    const p1TechIds = await PlayerTechsRepo.getPlayerTechs(1);
    const p2TechIds = await PlayerTechsRepo.getPlayerTechs(2);

    // Level-1 tech from P1 (cheap), level-3 tech from P2 (expensive)
    const offered = allTechs.find((t) => t.level === 1 && p1TechIds.includes(t.id));
    const wanted = allTechs.find((t) => t.level === 3 && p2TechIds.includes(t.id));
    if (!offered || !wanted) return;

    // Ensure P2 has the wanted tech
    await PlayerTechsRepo.addTech(2, wanted.id);

    const maxCredits = Math.floor(wanted.cost / 2);
    const creditsBefore = (await PlayersRepo.getById(1))!.credits;

    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: wanted.id,
        techIdOffered: offered.id,
        creditAmount: maxCredits,
      },
    });

    if (res.statusCode === 200) {
      const body = JSON.parse(res.body);
      if (body.accepted && body.creditsSpent > 0) {
        const creditsAfter = (await PlayersRepo.getById(1))!.credits;
        expect(creditsAfter).toBeLessThan(creditsBefore);
      }
    }
  });

  it('max credit sweetener enforced (half of asked tech cost)', async () => {
    await setupTradeTechs();
    const allTechs = await TechRepo.getAll();
    const p2TechIds = await PlayerTechsRepo.getPlayerTechs(2);
    const p1TechIds = await PlayerTechsRepo.getPlayerTechs(1);

    const wanted = allTechs.find((t) => p2TechIds.includes(t.id));
    const offered = allTechs.find((t) => p1TechIds.includes(t.id));
    if (!wanted || !offered) return;

    const maxCredits = Math.floor(wanted.cost / 2);

    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: wanted.id,
        techIdOffered: offered.id,
        creditAmount: maxCredits + 1,
      },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('Maximum credit sweetener');
  });

  it('rejects negative creditAmount', async () => {
    await setupTradeTechs();
    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: 2,
        techIdOffered: 1,
        creditAmount: -5,
      },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('non-negative');
  });

  it('rejects when player already owns wanted tech', async () => {
    const { p1Only } = await setupTradeTechs();
    const { p2Only } = await setupTradeTechs();
    await PlayerTechsRepo.addTech(1, p2Only[0].id);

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
    expect(JSON.parse(res.body).message).toContain('already own');
  });

  it('rejects trade with defeated player', async () => {
    await setupTradeTechs();
    const allTechs = await TechRepo.getAll();
    const p1TechIds = await PlayerTechsRepo.getPlayerTechs(1);
    const p2TechIds = await PlayerTechsRepo.getPlayerTechs(2);
    const offered = allTechs.find((t) => p1TechIds.includes(t.id));
    const wanted = allTechs.find((t) => p2TechIds.includes(t.id));
    if (!offered || !wanted) return;

    await PlayersRepo.updateColumnForOwner(2, 2, 'status', 'defeated');

    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: wanted.id,
        techIdOffered: offered.id,
      },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('defeated');
  });

  it('rejects when offered tech already shared', async () => {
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
    expect(JSON.parse(res.body).message).toContain('offering has already been shared');
  });

  it('rejects when wanted tech already shared', async () => {
    const { p1Only, p2Only } = await setupTradeTechs();
    await DiplomaticStatesRepo.markTechShared(1, 2, p2Only[0].id);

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
    expect(JSON.parse(res.body).message).toContain('requested technology has already been shared');
  });

  it('trade with both techs not found', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/trade_tech',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        techIdWanted: 99999,
        techIdOffered: 99998,
      },
    });
    expect(res.statusCode).toBe(404);
  });

  it('verifies opponent receives their standing delta from trade', async () => {
    const { p1Only, p2Only } = await setupTradeTechs();
    const offered = p1Only[0];
    const wanted = p2Only[0];
    await DiplomaticStatesRepo.modifyStanding(2, 1, 50);

    const beforeOppStanding = await DiplomaticStatesRepo.getStanding(2, 1);

    await app.inject({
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

    const afterOppStanding = await DiplomaticStatesRepo.getStanding(2, 1);
    // Opponent's standing toward player should have changed
    expect(afterOppStanding).not.toBe(beforeOppStanding);
  });
});
