import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame, PlayersRepo } from './integrationFixtures.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TributesRepo } from '../db/repositories/TributesRepo.js';
import { processTributePhase } from '../services/nextTurn/diplomacy/tributes.js';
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

function findDiplo(body: any, opponentId: number) {
  return (body.diplomaticStates || []).find((d: any) => d.opponentId === opponentId);
}

async function advanceTurn(app: FastifyInstance, currentPlayer = 1) {
  let res = await app.inject({
    method: 'POST',
    url: '/api/next_turn',
    payload: { currentPlayer },
  });
  let body = JSON.parse(res.body);
  while (body.pendingTreatyOffers?.length > 0) {
    const offer = body.pendingTreatyOffers[0];
    res = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: {
        currentPlayer,
        offerId: offer.id,
        action: offer.informational ? 'acknowledge' : 'decline',
      },
    });
    body = JSON.parse(res.body);
  }
  return body;
}

// ---------------------------------------------------------------
// Tests
// ---------------------------------------------------------------

describe('POST /api/offer_tribute', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await setupApp();
    await seedMinimalGame();
    // Set player 1's credits high enough for tributes
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 10000);
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 1000);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('accepts tribute during war', async () => {
    await DiplomaticStatesRepo.modifyStanding(1, 2, -50);
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 3 },
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).perTurnCredits).toBe(5);
  });

  it('rejects duplicate tribute for same pair', async () => {
    let res = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 3 },
    });
    expect(res.statusCode).toBe(200);

    res = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 3 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('already have');
  });

  it('rejects reverse tribute (recipient already receiving)', async () => {
    await DiplomaticStatesRepo.modifyStanding(2, 1, 50);
    let res = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 3 },
    });
    expect(res.statusCode).toBe(200);

    res = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 2, opponentId: 1, amountPerTurn: 5, duration: 2 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('already has an active tribute');
  });

  it('rejects amount exceeding net income', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 9999, duration: 1 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('100% of your net income');
  });

  it('rejects insufficient credits for full tribute', async () => {
    // credits=5, amountPerTurn=2, duration=3, total=6 > 5
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 49);
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 10 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('Insufficient credits');
  });

  it('rejects duration out of range', async () => {
    let res = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 11 },
    });
    expect(res.statusCode).toBe(400);

    res = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 0 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('creates tribute and applies immediate standing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 5 },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.perTurnCredits).toBe(5);
    expect(body.duration).toBe(5);
    expect(body.immediateStandingDelta).toBeGreaterThanOrEqual(0);

    // Verify tribute record
    const tribute = await TributesRepo.get(1, 2);
    expect(tribute).not.toBeNull();
    expect(tribute!.amountPerTurn).toBe(5);
    expect(tribute!.duration).toBe(5);
    expect(tribute!.turnsRemaining).toBe(5);
  });

  it('deducts total cost from payer and pays first turn', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 5 },
    });
    const player = await PlayersRepo.getById(1);
    expect(player!.credits).toBeCloseTo(10000 - 25);
    const opponent = await PlayersRepo.getById(2);
    expect(opponent!.credits).toBeCloseTo(1000 + 5);
  });
});

describe('tribute processing in nextTurn', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await setupApp();
    await seedMinimalGame();
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 10000);
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 1000);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('processes per-turn credit transfer and standing', async () => {
    await DiplomaticStatesRepo.modifyStanding(1, 2, 30);
    await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 8, duration: 5 },
    });

    const initialStanding = await DiplomaticStatesRepo.getStanding(2, 1);

    // Run next turn
    await advanceTurn(app);

    // Credits transferred: payer lost, recipient gained
    const beforePlayerCredits = 10000 - 40;
    const player = await PlayersRepo.getById(1);
    const opponent = await PlayersRepo.getById(2);
    // Player had beforePlayerCredits - tribute(8) + income(8 approx) - upkeep(0)
    expect(player!.credits).toBeGreaterThan(beforePlayerCredits - 10);
    expect(player!.credits).toBeLessThan(beforePlayerCredits + 10);
    // Opponent had 1000 + 8, now + tribute(8) + income(8 approx)
    expect(opponent!.credits).toBeGreaterThan(1000 + 8);

    // Standing increased on recipient's row (P2 toward payer P1)
    const newStanding = await DiplomaticStatesRepo.getStanding(2, 1);
    expect(newStanding).toBeGreaterThan(initialStanding);

    // Turns decremented
    const tribute = await TributesRepo.get(1, 2);
    expect(tribute!.turnsRemaining).toBe(4);
  });

  it('releases only funded installments and never debits the payer twice', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 3 },
    });
    expect(res.statusCode).toBe(200);

    expect((await PlayersRepo.getById(1))!.credits).toBeCloseTo(10000 - 15);
    expect((await PlayersRepo.getById(2))!.credits).toBeCloseTo(1000 + 5);
    expect((await TributesRepo.get(1, 2))!.remainingPayments).toBe(2);

    for (let turn = 2; turn <= 4; turn++) {
      await processTributePhase(await PlayersRepo.getAll(), turn);
    }

    expect((await PlayersRepo.getById(1))!.credits).toBeCloseTo(10000 - 15);
    expect((await PlayersRepo.getById(2))!.credits).toBeCloseTo(1000 + 15);
    expect(await TributesRepo.get(1, 2)).toBeNull();
  });

  it('expires tribute when turns run out', async () => {
    await DiplomaticStatesRepo.modifyStanding(1, 2, 30);
    await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 2 },
    });

    // Run turn 2
    await advanceTurn(app);
    expect((await TributesRepo.get(1, 2))!.turnsRemaining).toBe(1);

    // Run turn 3 (last turn processing, then expiry)
    await advanceTurn(app);
    expect(await TributesRepo.get(1, 2)).toBeNull();
  });
});

describe('POST /api/break_tribute', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await setupApp();
    await seedMinimalGame();
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 10000);
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 1000);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('breaks tribute and applies penalty', async () => {
    await DiplomaticStatesRepo.modifyStanding(1, 2, 30);
    const offerRes = await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 5 },
    });
    expect(offerRes.statusCode).toBe(200);
    const initialStanding = await DiplomaticStatesRepo.getStanding(1, 2);

    const res = await app.inject({
      method: 'POST',
      url: '/api/break_tribute',
      payload: { currentPlayer: 1, opponentId: 2 },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.penalty).toBeLessThanOrEqual(0);

    // Tribute is gone
    expect(await TributesRepo.get(1, 2)).toBeNull();

    // Standing decreased by penalty
    const newStanding = await DiplomaticStatesRepo.getStanding(1, 2);
    expect(newStanding).toBeLessThan(initialStanding);
  });

  it('rejects breaking a non-existent tribute', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/break_tribute',
      payload: { currentPlayer: 1, opponentId: 2 },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('No active tribute');
  });
});

describe('diplomatic state includes active tribute', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await setupApp();
    await seedMinimalGame();
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 10000);
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 1000);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('shows activeTribute in game state after offer', async () => {
    await DiplomaticStatesRepo.modifyStanding(1, 2, 30);
    await app.inject({
      method: 'POST',
      url: '/api/offer_tribute',
      payload: { currentPlayer: 1, opponentId: 2, amountPerTurn: 5, duration: 5 },
    });

    // Run next turn to get game data
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    const diplo = findDiplo(body, 2);
    expect(diplo).not.toBeNull();
    expect(diplo.activeTribute).not.toBeNull();
    expect(diplo.activeTribute.payerId).toBe(1);
    expect(diplo.activeTribute.recipientId).toBe(2);
    expect(diplo.activeTribute.amountPerTurn).toBe(5);
  });
});
