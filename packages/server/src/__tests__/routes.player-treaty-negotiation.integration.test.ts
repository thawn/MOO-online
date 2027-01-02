import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildApp, seedMinimalGame, PlayersRepo } from './integrationFixtures.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { computeOpponentIncome } from '../services/playerStats.js';
import { computeSweetenerValue, listProposerAssets } from '../services/treatyNegotiation.js';
import { getTestPool } from './testDb.js';
import {
  TREATY_COUNTER_TARGET_PROBABILITY,
  creditsForStandingDelta,
  round2,
  standingDeltaFromCredits,
  treatyAcceptanceWithSweeteners,
  type TreatyCounterOffer,
  type TreatySweeteners,
} from '@mooo/shared';

describe('player-initiated treaty negotiation', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    app = await buildApp();
    await seedMinimalGame();
    await PlayersRepo.updateColumnForOwner(1, 1, 'turn', 10);
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 100000);
    await DiplomaticStatesRepo.ensureExists(1, 2);
    await DiplomaticStatesRepo.ensureExists(2, 1);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  it('returns player transferable assets and threshold factor for negotiation context', async () => {
    const allTechs = await TechRepo.getAll();
    const tech = [...allTechs].sort((a, b) => b.cost - a.cost)[0];
    await PlayerTechsRepo.addTech(1, tech.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/treaty_negotiation_context',
      payload: { currentPlayer: 1, opponentId: 2 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.playerAssets.credits).toBe(100000);
    expect(body.playerAssets.techs.map((t: { id: number }) => t.id)).toContain(tech.id);
    expect(body.thresholdFactor).toBe(1);

    const self = await app.inject({
      method: 'POST',
      url: '/api/treaty_negotiation_context',
      payload: { currentPlayer: 1, opponentId: 1 },
    });
    expect(self.statusCode).toBe(400);
  });

  it.each([
    [0.49, true],
    [0.51, false],
  ])('uses the previewed chance for the acceptance roll %s', async (roll, accepted) => {
    await getTestPool().execute(
      'UPDATE players SET treaty_threshold_factor = ? WHERE id = ?',
      [0.5, 1]
    );
    const sweeteners = { credits: 100, techIds: [], planetIds: [] };
    const assets = await listProposerAssets(1, 2);
    const value = computeSweetenerValue(assets, sweeteners);
    await DiplomaticStatesRepo.modifyStanding(1, 2, -60);
    await DiplomaticStatesRepo.modifyStanding(2, 1, 5 - value);

    const context = await app.inject({
      method: 'POST',
      url: '/api/treaty_negotiation_context',
      payload: { currentPlayer: 1, opponentId: 2 },
    });
    const state = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    const standing = state
      .json()
      .diplomaticStates.find((s: { opponentId: number }) => s.opponentId === 2).standing;
    expect(
      treatyAcceptanceWithSweeteners(
        standing,
        'non_aggression',
        value,
        context.json().thresholdFactor
      )
    ).toBeCloseTo(0.5);

    vi.spyOn(Math, 'random').mockReturnValue(roll);
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'non_aggression', sweeteners },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().accepted).toBe(accepted);
  });

  it('accepts an offer with sweeteners and transfers the offered assets', async () => {
    const recipient = (await PlayersRepo.getById(2))!;
    const recipientIncome = await computeOpponentIncome(2, recipient);
    const credits = Math.max(1, Math.ceil((8 * recipientIncome) / 2));
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const beforeStanding = await DiplomaticStatesRepo.getStanding(2, 1);
    const beforeCredits1 = (await PlayersRepo.getById(1))!.credits!;
    const beforeCredits2 = (await PlayersRepo.getById(2))!.credits!;

    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
        sweeteners: { credits, techIds: [], planetIds: [] },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.accepted).toBe(true);
    expect(body.counterOffer).toBeUndefined();
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
    expect((await PlayersRepo.getById(1))!.credits).toBe(beforeCredits1 - credits);
    expect((await PlayersRepo.getById(2))!.credits).toBe(beforeCredits2 + credits);
    const afterStanding = await DiplomaticStatesRepo.getStanding(2, 1);
    expect(afterStanding).toBeGreaterThan(beforeStanding);
  });

  it('returns a same-treaty 95% counter-offer and accepts it deterministically', async () => {
    await DiplomaticStatesRepo.modifyStanding(2, 1, 5);
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.999).mockReturnValueOnce(0);
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'non_aggression' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.accepted).toBe(false);
    const counter = body.counterOffer as TreatyCounterOffer;
    expect(counter).toBeDefined();
    expect(counter.treatyType).toBe('non_aggression');
    expect(counter.requestedTreatyType).toBe('non_aggression');
    expect(counter.guaranteed).toBe(true);
    expect(counter.additionalSweeteners.credits).toBeGreaterThan(0);
    expect(counter.sweeteners.credits).toBe(counter.additionalSweeteners.credits);
    expect(counter.targetAcceptanceChance).toBe(TREATY_COUNTER_TARGET_PROBABILITY);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();

    const assets = await listProposerAssets(1, 2);
    const value = computeSweetenerValue(assets, counter.sweeteners);
    expect(value + 0.005).toBeGreaterThanOrEqual(counter.value);
    const chance = treatyAcceptanceWithSweeteners(
      await DiplomaticStatesRepo.getStanding(2, 1),
      counter.treatyType,
      value
    );
    expect(chance).toBeGreaterThanOrEqual(TREATY_COUNTER_TARGET_PROBABILITY - 1e-9);

    const beforeCredits = (await PlayersRepo.getById(1))!.credits!;
    const accept = await app.inject({
      method: 'POST',
      url: '/api/accept_treaty_counter_offer',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: counter.treatyType,
        sweeteners: counter.sweeteners,
      },
    });
    expect(accept.statusCode).toBe(200);
    expect(accept.json().accepted).toBe(true);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
    expect((await PlayersRepo.getById(1))!.credits).toBe(
      beforeCredits - counter.sweeteners.credits
    );
  });

  it('accepts the returned same-treaty counter-offer directly at the 95% boundary', async () => {
    const recipient = (await PlayersRepo.getById(2))!;
    const income = await computeOpponentIncome(2, recipient);
    const credits = creditsForStandingDelta(7, income)!;
    const creditDelta = standingDeltaFromCredits(credits, income);
    const boundaryStanding = round2(12.12 - creditDelta);
    const current = await DiplomaticStatesRepo.getStanding(2, 1);
    await DiplomaticStatesRepo.modifyStanding(2, 1, boundaryStanding - current);
    expect(boundaryStanding + creditDelta).toBeCloseTo(12.12, 2);
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.999).mockReturnValueOnce(0);
    const offerRes = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'non_aggression' },
    });
    const counter = offerRes.json().counterOffer as TreatyCounterOffer;
    expect(counter).toBeDefined();
    const assets = await listProposerAssets(1, 2);
    const value = computeSweetenerValue(assets, counter.sweeteners);
    const chance = treatyAcceptanceWithSweeteners(
      await DiplomaticStatesRepo.getStanding(2, 1),
      counter.treatyType,
      value
    );
    expect(chance).toBeGreaterThanOrEqual(TREATY_COUNTER_TARGET_PROBABILITY - 1e-9);

    const accept = await app.inject({
      method: 'POST',
      url: '/api/accept_treaty_counter_offer',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: counter.treatyType,
        sweeteners: counter.sweeteners,
      },
    });
    expect(accept.statusCode).toBe(200);
    expect(accept.json().accepted).toBe(true);
  });

  it('counters with a lower treaty tier when the requested tier is unreachable', async () => {
    await DiplomaticStatesRepo.modifyStanding(2, 1, 5);
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.999).mockReturnValueOnce(0);
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'alliance' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.accepted).toBe(false);
    const counter = body.counterOffer as TreatyCounterOffer;
    expect(counter).toBeDefined();
    expect(counter.requestedTreatyType).toBe('alliance');
    expect(counter.treatyType).not.toBe('alliance');
    expect(counter.treatyType).toBe('non_aggression');
    expect(counter.guaranteed).toBe(true);
    const assets = await listProposerAssets(1, 2);
    const value = computeSweetenerValue(assets, counter.sweeteners);
    const chance = treatyAcceptanceWithSweeteners(
      await DiplomaticStatesRepo.getStanding(2, 1),
      counter.treatyType,
      value
    );
    expect(chance).toBeGreaterThanOrEqual(TREATY_COUNTER_TARGET_PROBABILITY - 1e-9);

    const accept = await app.inject({
      method: 'POST',
      url: '/api/accept_treaty_counter_offer',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: counter.treatyType,
        sweeteners: counter.sweeteners,
      },
    });
    expect(accept.statusCode).toBe(200);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
  });

  it('declines when no counter tier is reachable', async () => {
    await DiplomaticStatesRepo.modifyStanding(2, 1, -20);
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.999).mockReturnValueOnce(0);
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'alliance' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.accepted).toBe(false);
    expect(body.counterOffer).toBeUndefined();
  });

  it('declines without a counter-offer when the counter-offer probability roll fails', async () => {
    await DiplomaticStatesRepo.modifyStanding(2, 1, 5);
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.999).mockReturnValueOnce(0.5);
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'non_aggression' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.accepted).toBe(false);
    expect(body.counterOffer).toBeUndefined();
  });

  it('refuses to accept a counter-offer below the 95% target', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/accept_treaty_counter_offer',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
        sweeteners: { credits: 0, techIds: [], planetIds: [] },
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('95%');
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
  });

  it('rejects untransferable sweetener assets', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        treatyType: 'non_aggression',
        sweeteners: { credits: 0, techIds: [999999], planetIds: [] },
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('not transferable');
  });

  it('does not make a counter-offer for a war declaration', async () => {
    await DiplomaticStatesRepo.modifyStanding(2, 1, -40);
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const res = await app.inject({
      method: 'POST',
      url: '/api/offer_treaty',
      payload: { currentPlayer: 1, opponentId: 2, treatyType: 'war' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.accepted).toBe(false);
    expect(body.counterOffer).toBeUndefined();
  });
});

describe('extended sweetener builder', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    app = await buildApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  it('preserves existing sweeteners and adds only the shortfall', async () => {
    const { buildSweetenerBundleFromAssets } = await import('../services/treatyNegotiation.js');
    const assets = await listProposerAssets(1, 2);
    assets.recipientIncome = 100;
    assets.credits = 500;
    assets.techs = [
      { id: 1, name: 'T1', cost: 100, standingValue: 4 },
      { id: 2, name: 'T2', cost: 200, standingValue: 8 },
    ];
    assets.planets = [];
    const existing: TreatySweeteners = { credits: 50, techIds: [], planetIds: [] };
    const built = buildSweetenerBundleFromAssets(assets, 10, existing);
    expect(built.achievable).toBe(true);
    expect(built.sweeteners.credits).toBeGreaterThan(existing.credits);
    expect(built.value).toBeGreaterThanOrEqual(10);
    expect(computeSweetenerValue(assets, built.sweeteners)).toBe(built.value);
  });
});
