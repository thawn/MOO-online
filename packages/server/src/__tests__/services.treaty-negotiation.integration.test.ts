import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildApp, seedMinimalGame, PlayersRepo, PlanetsRepo } from './integrationFixtures.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { sendGift } from '../services/sendGift.js';
import { computeOpponentIncome } from '../services/playerStats.js';
import { creditsForStandingDelta, planetCompensationValue } from '@mooo/shared';
import {
  applySweeteners,
  applyTreatyAgreement,
  buildSweetenerBundle,
  finalizeAcceptedAgreement,
  listProposerAssets,
  resolveAiTreatyOffer,
} from '../services/treatyNegotiation.js';
import { applyTreatyGoodwill } from '../services/nextTurn/diplomacy/goodwill.js';

describe('treaty negotiation services', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    app = await buildApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  it('does not create a fake peace treaty when tracking standing improvements', async () => {
    const result = await sendGift(1, 2, { credits: 100, techIds: [], planetIds: [] });
    expect(result.ok).toBe(true);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
    expect(await TreatiesRepo.getStandingImprovedTurn(1, 2)).toBeGreaterThan(0);
  });

  it('builds a credits-first bundle matching the standing gap', async () => {
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 100000);
    const bundle = await buildSweetenerBundle(2, 1, 'non_aggression');
    expect(bundle.deficit).toBe(10);
    expect(bundle.sweeteners.credits).toBeGreaterThan(0);
    expect(bundle.sweeteners.techIds).toEqual([]);
    expect(bundle.sweeteners.planetIds).toEqual([]);
    expect(bundle.value).toBeGreaterThanOrEqual(10);
  });

  it('uses a technology when credits are unavailable', async () => {
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 0);
    const allTechs = await TechRepo.getAll();
    const expensive = [...allTechs].sort((a, b) => b.cost - a.cost)[0];
    await PlayerTechsRepo.addTech(2, expensive.id);
    await DiplomaticStatesRepo.modifyStanding(1, 2, 0);
    const bundle = await buildSweetenerBundle(2, 1, 'non_aggression');
    expect(bundle.sweeteners.techIds).toContain(expensive.id);
    expect(bundle.value).toBeGreaterThan(0);
  });

  it('transfers a planet with colony-ship donation value plus population and specials', async () => {
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 0);
    await PlayersRepo.updateColumnForOwner(2, 2, 'homeworld_name', 'New Eden');
    const starId = (await PlanetsRepo.getByOwner(2))[0].star_id;
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Border Colony',
        environment: 'terran',
        size: 'medium',
        special: 'rich',
        max_pop: 9.6,
        owner_id: 2,
        population: 2,
        industry: 50,
        troops: 0,
      },
    ]);
    const p1 = (await PlayersRepo.getById(1))!;
    const recipientIncome = await computeOpponentIncome(1, p1);
    const expectedValue = planetCompensationValue(2, recipientIncome, 'rich');
    const assets = await listProposerAssets(2, 1);
    expect(assets.planets).toHaveLength(1);
    expect(assets.planets[0].standingValue).toBe(expectedValue);
    const bundle = await buildSweetenerBundle(2, 1, 'non_aggression');
    expect(bundle.sweeteners.planetIds).toEqual([assets.planets[0].id]);
    expect(bundle.value).toBeGreaterThanOrEqual(expectedValue);

    const planetId = bundle.sweeteners.planetIds[0];
    const before = await DiplomaticStatesRepo.getStanding(1, 2);
    const applied = await applySweeteners(2, 1, bundle.sweeteners, 1);
    expect(applied).toBeGreaterThanOrEqual(expectedValue);
    expect((await PlanetsRepo.getById(planetId))?.owner_id).toBe(1);
    expect(await PlanetsRepo.getByOwner(2)).toHaveLength(1);
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBeGreaterThan(before);
    // The giver cannot offer its last remaining planet.
    const after = await listProposerAssets(2, 1);
    expect(after.planets).toEqual([]);
  });

  it('applies compensation in both directions in one treaty agreement', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 100000);
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 100000);
    const p1 = (await PlayersRepo.getById(1))!;
    const p2 = (await PlayersRepo.getById(2))!;
    const p1Income = await computeOpponentIncome(1, p1);
    const p2Income = await computeOpponentIncome(2, p2);
    const aiGives = creditsForStandingDelta(4, p1Income)!;
    const playerGives = creditsForStandingDelta(5, p2Income)!;

    const result = await applyTreatyAgreement(
      2,
      1,
      'non_aggression',
      { credits: aiGives, techIds: [], planetIds: [] },
      { credits: playerGives, techIds: [], planetIds: [] }
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.sweetenerValue).toBeGreaterThanOrEqual(4);
    expect(result.data.recipientSweetenerValue).toBeGreaterThanOrEqual(5);
    expect((await PlayersRepo.getById(1))!.credits).toBe(100000 + aiGives - playerGives);
    expect((await PlayersRepo.getById(2))!.credits).toBe(100000 - aiGives + playerGives);
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBeGreaterThan(0);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBeGreaterThan(0);
  });

  it('offers peace compensation after an AI war declaration and recovers to neutral', async () => {
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 100000);
    const empty = { credits: 0, techIds: [], planetIds: [] };
    await applyTreatyAgreement(2, 1, 'war', empty);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(-25);

    const bundle = await buildSweetenerBundle(2, 1, 'peace');
    expect(bundle.deficit).toBe(25);
    expect(bundle.sweeteners.credits).toBeGreaterThan(0);
    expect(bundle.value).toBeGreaterThan(0);

    const agreement = await applyTreatyAgreement(2, 1, 'peace', bundle.sweeteners);
    expect(agreement.ok).toBe(true);
    const treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
    expect(treaty).toMatchObject({ goodwillTarget: 0, goodwillTurnsRemaining: 5 });

    for (let i = 0; i < 5; i++) await applyTreatyGoodwill();
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(0);
  });

  it('keeps an accepted AI goodwill ramp independent of other standing changes', async () => {
    const empty = { credits: 0, techIds: [], planetIds: [] };
    const agreement = await applyTreatyAgreement(2, 1, 'non_aggression', empty);
    expect(agreement.ok).toBe(true);
    const treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
    expect(treaty).toMatchObject({
      goodwillTarget: 17,
      goodwillTurnsRemaining: 5,
      goodwillRemaining1To2: 17,
      goodwillRemaining2To1: 17,
    });

    // Another standing improvement in the meantime must not reduce the ramp.
    await DiplomaticStatesRepo.modifyStanding(1, 2, 7);
    await DiplomaticStatesRepo.modifyStanding(2, 1, 7);
    for (let i = 0; i < 5; i++) await applyTreatyGoodwill();
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(24);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(24);
  });

  it('keeps an accepted AI goodwill ramp going after a standing drop', async () => {
    const empty = { credits: 0, techIds: [], planetIds: [] };
    const agreement = await applyTreatyAgreement(2, 1, 'non_aggression', empty);
    expect(agreement.ok).toBe(true);

    await DiplomaticStatesRepo.modifyStanding(1, 2, -5);
    await DiplomaticStatesRepo.modifyStanding(2, 1, -5);
    for (let i = 0; i < 5; i++) await applyTreatyGoodwill();
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(12);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(12);
  });

  it('does not cancel an accepted AI goodwill ramp when another treaty is accepted', async () => {
    const empty = { credits: 0, techIds: [], planetIds: [] };
    const aiAgreement = await applyTreatyAgreement(2, 1, 'non_aggression', empty);
    expect(aiAgreement.ok).toBe(true);

    const playerAgreement = await finalizeAcceptedAgreement(1, 2, 'mutual_defense', {
      sweeteners: empty,
      combatPolicy: 'formation',
      allowRecipientSweeteners: false,
      currentTurn: 0,
    });
    expect(playerAgreement.ok).toBe(true);
    if (!playerAgreement.ok) return;
    const formationBonus = playerAgreement.data.formationBonus;
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('mutual_defense');
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.goodwillTurnsRemaining).toBe(5);

    for (let i = 0; i < 5; i++) await applyTreatyGoodwill();
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(17 + formationBonus);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(17 + formationBonus);
  });

  it('applies the same sweetener rules to AI-vs-AI offers', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 100000);
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 0, 0);
    await DiplomaticStatesRepo.modifyStanding(2, 1, 25);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const beforeCredits = (await PlayersRepo.getById(1))!.credits;

    const result = await resolveAiTreatyOffer(1, 2, 'mutual_defense');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.accepted).toBe(true);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('mutual_defense');
    expect((await PlayersRepo.getById(1))!.credits).toBeLessThan(beforeCredits);
    expect((await PlayersRepo.getById(2))!.credits).toBeGreaterThan(1000);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBeGreaterThan(25);
  });
});
