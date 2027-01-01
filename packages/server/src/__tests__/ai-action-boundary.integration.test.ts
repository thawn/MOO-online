import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  applyAiAction,
  FleetsRepo,
  PlanetsRepo,
  ShipDesignsRepo,
  ShipsRepo,
  seedCloseStars,
  seedMinimalGame,
} from './integrationFixtures.js';
import { AiAttackCampaignsRepo } from '../db/repositories/AiAttackCampaignsRepo.js';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

describe('AI action boundary', () => {
  beforeEach(async () => {
    currentPool = createTestDb();
  });

  afterEach(async () => {
    await currentPool.close();
  });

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
});
