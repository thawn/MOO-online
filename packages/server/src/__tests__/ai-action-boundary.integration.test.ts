import { describe, it, expect } from 'vitest';
import {
  applyAiAction,
  FleetsRepo,
  PlanetsRepo,
  PlayersRepo,
  ShipDesignsRepo,
  ShipsRepo,
  seedCloseStars,
  seedMinimalGame,
} from './integrationFixtures.js';
import { AiAttackCampaignsRepo } from '../db/repositories/AiAttackCampaignsRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { getTestPool } from './testDb.js';

describe('AI action boundary', () => {
  it('persists slider focus through setPlanetSliders', async () => {
    await seedMinimalGame();
    const planets = await PlanetsRepo.getAll();
    const earth = planets.find((planet) => planet.name === 'Earth')!;
    const result = await applyAiAction(1, {
      type: 'setPlanetSliders',
      planetId: earth.id,
      shipResources: 20,
      defenseResources: 20,
      industryResources: 20,
      ecoResources: 20,
      researchResources: 20,
      focus: 'researchResources',
    });
    expect(result?.ok).toBe(true);
    const updated = await PlanetsRepo.getById(earth.id);
    expect(updated?.focus).toBe('researchResources');
  });

  it('passes explicit fleet detachment through moveShip', async () => {
    const { star1, star2 } = await seedCloseStars();
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const design = designs.find((d) => d.components.includes('ftl_drive'))!;
    const fleet = await FleetsRepo.insert(1, 'Alpha');
    const lead = await ShipsRepo.insert({
      name: 'Lead',
      owner_id: 1,
      design_id: design.id,
      location_type: 'star',
      location_id: star1.id,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: fleet.id,
    });
    const mate = await ShipsRepo.insert({
      name: 'Mate',
      owner_id: 1,
      design_id: design.id,
      location_type: 'star',
      location_id: star1.id,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: fleet.id,
    });

    const result = await applyAiAction(1, {
      type: 'moveShip',
      shipId: lead.id,
      destStarId: star2.id,
      detachFromFleet: true,
    });
    expect(result?.ok).toBe(true);
    const moved = await ShipsRepo.getById(lead.id);
    expect(moved?.fleet_id).toBeNull();
    expect(moved?.dest_star_id).toBe(star2.id);
    const mateAfter = await ShipsRepo.getById(mate.id);
    expect(mateAfter?.fleet_id).toBe(fleet.id);
    expect(mateAfter?.location_type).toBe('star');
  });

  it('persists attack campaign targets through the treaty service', async () => {
    const { star2 } = await seedMinimalGame();
    const targetPlanet = (await PlanetsRepo.getAll()).find((planet) => planet.owner_id === 2)!;
    const result = await applyAiAction(1, {
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'war',
      attackTargets: [
        {
          planetId: targetPlanet.id,
          starId: star2.id,
          origin: 'initial',
          addedTurn: 1,
        },
      ],
    });
    expect(result?.ok).toBe(true);
    const campaign = await AiAttackCampaignsRepo.get(1, 2);
    expect(campaign?.status).toBe('active');
    expect(campaign?.targetPlanets.map((target) => target.planetId)).toEqual([targetPlanet.id]);
  });

  it('rejects attack targets not owned by the treaty opponent', async () => {
    const { star1 } = await seedMinimalGame();
    const ownPlanet = (await PlanetsRepo.getAll()).find((planet) => planet.owner_id === 1)!;
    const result = await applyAiAction(1, {
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'war',
      attackTargets: [
        { planetId: ownPlanet.id, starId: star1.id, origin: 'initial', addedTurn: 1 },
      ],
    });
    expect(result?.ok).toBe(false);
    if (result && !result.ok) expect(result.status).toBe(400);
    const campaign = await AiAttackCampaignsRepo.get(1, 2);
    expect(campaign).toBeNull();
  });

  it('rolls back treaty and sweetener writes when an AI sweetener fails', async () => {
    await seedMinimalGame();
    // Recipient standing 8 vs non-aggression threshold 10 → bundle needs a credit sweetener.
    await DiplomaticStatesRepo.modifyStanding(2, 1, 8);
    const credits1Before = (await PlayersRepo.getById(1))!.credits;
    const credits2Before = (await PlayersRepo.getById(2))!.credits;

    await getTestPool().execute(`
      CREATE TRIGGER fail_sweetener_recipient_credits
      BEFORE UPDATE OF credits ON players
      WHEN NEW.id = 2
      BEGIN
        SELECT RAISE(ABORT, 'injected sweetener failure');
      END;
    `);

    const result = await applyAiAction(1, {
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'non_aggression',
    });

    expect(result).toBeNull();
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
    expect((await PlayersRepo.getById(1))!.credits).toBeCloseTo(credits1Before);
    expect((await PlayersRepo.getById(2))!.credits).toBeCloseTo(credits2Before);
  });
});

describe('AI war declaration atomicity', () => {
  it('rolls back the war treaty and standing if campaign recording fails', async () => {
    await seedMinimalGame();
    const targetPlanet = (await PlanetsRepo.getAll()).find((planet) => planet.owner_id === 2)!;
    const standingBefore = await DiplomaticStatesRepo.getStanding(1, 2);
    const standingBeforeOpp = await DiplomaticStatesRepo.getStanding(2, 1);

    await getTestPool().execute(`
      CREATE TRIGGER fail_attack_campaign_insert
      BEFORE INSERT ON ai_attack_campaigns
      BEGIN
        SELECT RAISE(ABORT, 'injected campaign failure');
      END;
    `);

    const result = await applyAiAction(1, {
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'war',
      attackTargets: [
        {
          planetId: targetPlanet.id,
          starId: targetPlanet.star_id,
          origin: 'initial',
          addedTurn: 1,
        },
      ],
    });

    expect(result).toBeNull();
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(standingBefore);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(standingBeforeOpp);
    expect(await AiAttackCampaignsRepo.get(1, 2)).toBeNull();
  });
});
