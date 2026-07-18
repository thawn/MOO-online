/**
 * Integration tests for treaty cooldown bypass on war declarations.
 *
 * Verifies that war treaty proposals bypass the TREATY_COOLDOWN_TURNS restriction
 * while other treaty types remain subject to cooldown.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame, PlayersRepo } from './integrationFixtures.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';

// ----------------------------------------------------------------
// Shared mutable pool — reassigned in beforeEach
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

// ================================================================
// War cooldown bypass
// ================================================================

describe('POST /api/offer_treaty — war cooldown bypass', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();

    // Set player turn to 10 so cooldown math is predictable
    await PlayersRepo.updateColumnForOwner(1, 1, 'turn', 10);

    // Set standing to negative so war can be offered
    await DiplomaticStatesRepo.modifyStanding(1, 2, -60);
  });

  it('allows war declaration on cooldown', async () => {
    // Set lastProposalTurn to 10 (current turn), so we're on cooldown
    await TreatiesRepo.setLastProposalTurn(1, 2, 10);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'war',
      },
    });

    const body = JSON.parse(res.body);
    // Should NOT return cooldown error — war bypasses cooldown
    expect(body.message).not.toContain('cooldown');
  });

  it('blocks non-war treaty on cooldown', async () => {
    // Set lastProposalTurn with war treaty (not peace, since positive treaties lift cooldown)
    await TreatiesRepo.createOrReplace(1, 2, 'war', 10, 10);

    // Set standing positive for non-war treaty
    await DiplomaticStatesRepo.modifyStanding(1, 2, 50);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
      },
    });

    const body = JSON.parse(res.body);
    expect(body.message).toContain('cooldown');
  });

  it('allows non-war treaty after cooldown expires', async () => {
    // Set lastProposalTurn to 5, current turn 10, cooldown = 3, expired
    await TreatiesRepo.setLastProposalTurn(1, 2, 5);

    // Set standing positive for non-war treaty
    const existing = await DiplomaticStatesRepo.getStanding(1, 2);
    await DiplomaticStatesRepo.modifyStanding(1, 2, 100 - existing);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
      },
    });

    const body = JSON.parse(res.body);
    expect(body.message).not.toContain('cooldown');
  });

  it('rejects war declaration when standing is non-negative', async () => {
    // Set standing to positive
    const existing = await DiplomaticStatesRepo.getStanding(1, 2);
    await DiplomaticStatesRepo.modifyStanding(1, 2, 100 - existing);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'war',
      },
    });

    const body = JSON.parse(res.body);
    expect(res.statusCode).toBe(400);
    expect(body.message).toContain('positive standing');
  });

  it('allows war declaration immediately after a non-aggression treaty offer', async () => {
    // First, offer non_aggression to set lastProposalTurn
    const existingStanding = await DiplomaticStatesRepo.getStanding(1, 2);
    await DiplomaticStatesRepo.modifyStanding(1, 2, 50 - existingStanding);

    const treatyRes = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
      },
    });
    expect(treatyRes.statusCode).toBe(200);

    // Now immediately try war — bypasses cooldown, but standing check still applies
    await DiplomaticStatesRepo.modifyStanding(1, 2, -80);

    const warRes = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'war',
      },
    });

    const warBody = JSON.parse(warRes.body);
    // Should not fail with cooldown error (may fail for other reasons, but not cooldown)
    expect(warBody.message).not.toContain('cooldown');
  });
});

// ================================================================
// Positive treaty lifts cooldown
// ================================================================

describe('POST /api/offer_treaty — positive standing action lifts cooldown', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();

    await PlayersRepo.updateColumnForOwner(1, 1, 'turn', 10);
  });

  it('allows non-war treaty when standing improved after last proposal', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'peace', 5, 9);
    TreatiesRepo.setStandingImprovedTurn(1, 2, 10);

    const existing = await DiplomaticStatesRepo.getStanding(1, 2);
    await DiplomaticStatesRepo.modifyStanding(1, 2, 50 - existing);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
      },
    });

    const body = JSON.parse(res.body);
    expect(body.message).not.toContain('cooldown');
  });

  it('blocks non-war treaty when standing improved before last proposal', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'war', 10, 10);
    TreatiesRepo.setStandingImprovedTurn(1, 2, 5);

    const existing = await DiplomaticStatesRepo.getStanding(1, 2);
    await DiplomaticStatesRepo.modifyStanding(1, 2, 30 - existing);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'ceasefire',
      },
    });

    const body = JSON.parse(res.body);
    expect(body.message).toContain('cooldown');
  });

  it('war declaration bypasses cooldown regardless', async () => {
    await TreatiesRepo.createOrReplace(1, 2, 'peace', 5, 10);
    await DiplomaticStatesRepo.modifyStanding(1, 2, -60);

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'war',
      },
    });

    const body = JSON.parse(res.body);
    expect(body.message).not.toContain('cooldown');
  });
});
