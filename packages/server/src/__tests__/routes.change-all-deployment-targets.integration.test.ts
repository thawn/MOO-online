import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  buildApp,
  seedSinglePlayer,
  seedMinimalGame,
  StarsRepo,
  PlanetsRepo,
} from './integrationFixtures.js';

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

let currentPool: ReturnType<typeof createTestDb>;

describe('change_all_deployment_targets', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('changes deployment targets for all stars deploying to the from star', async () => {
    const { star: star1 } = await seedSinglePlayer();

    const [star2] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Beta',
        x: 0.51,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const [star3] = await StarsRepo.insertMany([
      {
        type: 'white',
        name: 'Gamma',
        x: 0.52,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const [star4] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Delta',
        x: 0.53,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);

    // Add planets at star2 and star3 owned by P1
    await PlanetsRepo.insertMany([
      {
        star_id: star2.id,
        name: 'Beta-1',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 50,
        troops: 0,
      },
      {
        star_id: star3.id,
        name: 'Gamma-1',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 50,
        troops: 0,
      },
    ]);

    // Set up: star1 and star2 both deploy to star3
    await StarsRepo.updateColumn(star1.id, 'deployment_target_star_id', star3.id);
    await StarsRepo.updateColumn(star2.id, 'deployment_target_star_id', star3.id);

    // Change all targets from star3 to star4
    const res = await app.inject({
      method: 'POST',
      url: '/api/change_all_deployment_targets',
      payload: {
        currentPlayer: 1,
        fromStarId: star3.id,
        targetStarId: star4.id,
      },
    });

    expect(res.statusCode).toBe(200);

    const stars = await StarsRepo.getAll();
    const s1 = stars.find((s: any) => s.id === star1.id);
    const s2 = stars.find((s: any) => s.id === star2.id);
    expect(s1?.deployment_target_star_id).toBe(star4.id);
    expect(s1?.deployment_attack_targets).toBe('');
    expect(s2?.deployment_target_star_id).toBe(star4.id);
    expect(s2?.deployment_attack_targets).toBe('');
  });

  it('only changes deployment targets for stars owned by the player', async () => {
    const { star: star1 } = await seedSinglePlayer();

    // Create a second player
    await PlanetsRepo.insertMany([
      {
        star_id: 999,
        name: 'dummy',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 1,
        owner_id: 2,
        population: 1,
        industry: 1,
        troops: 0,
      },
    ]);
    // We need star2 (P2 owned) and star3 (target), star5 (new target — close to star1)
    const [star2] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Beta',
        x: 0.51,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const [star3] = await StarsRepo.insertMany([
      {
        type: 'white',
        name: 'Gamma',
        x: 0.52,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const [star5] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Delta',
        x: 0.53,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);

    // star1 (P1 owned) deploys to star3
    // star2 (P2 owned) deploys to star3
    await PlanetsRepo.insertMany([
      {
        star_id: star2.id,
        name: 'Beta-1',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 2,
        population: 2,
        industry: 50,
        troops: 0,
      },
    ]);

    await StarsRepo.updateColumn(star1.id, 'deployment_target_star_id', star3.id);
    await StarsRepo.updateColumn(star2.id, 'deployment_target_star_id', star3.id);

    // Player 1 changes all from star3 to star5
    const res = await app.inject({
      method: 'POST',
      url: '/api/change_all_deployment_targets',
      payload: {
        currentPlayer: 1,
        fromStarId: star3.id,
        targetStarId: star5.id,
      },
    });

    expect(res.statusCode).toBe(200);

    const stars = await StarsRepo.getAll();
    const s1 = stars.find((s: any) => s.id === star1.id);
    const s2 = stars.find((s: any) => s.id === star2.id);
    // star1 (P1) should be updated
    expect(s1?.deployment_target_star_id).toBe(star5.id);
    // star2 (P2) should NOT be updated
    expect(s2?.deployment_target_star_id).toBe(star3.id);
  });

  it('returns 400 if target star equals from star', async () => {
    const { star: star1 } = await seedSinglePlayer();

    const [star2] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Beta',
        x: 0.3,
        y: 0.3,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);

    await StarsRepo.updateColumn(star1.id, 'deployment_target_star_id', star2.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/change_all_deployment_targets',
      payload: {
        currentPlayer: 1,
        fromStarId: star2.id,
        targetStarId: star2.id,
      },
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body.toString());
    expect(body.message).toContain('different');
  });

  it('returns 404 if target star does not exist', async () => {
    const { star: star1 } = await seedSinglePlayer();

    const [star2] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Beta',
        x: 0.3,
        y: 0.3,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);

    await StarsRepo.updateColumn(star1.id, 'deployment_target_star_id', star2.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/change_all_deployment_targets',
      payload: {
        currentPlayer: 1,
        fromStarId: star2.id,
        targetStarId: 999,
      },
    });

    expect(res.statusCode).toBe(404);
  });

  it('returns 404 if no stars deploy to the from star', async () => {
    const { star: _star1 } = await seedSinglePlayer();

    const [star2] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Beta',
        x: 0.51,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const [star3] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Delta',
        x: 0.52,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);

    const res = await app.inject({
      method: 'POST',
      url: '/api/change_all_deployment_targets',
      payload: {
        currentPlayer: 1,
        fromStarId: star3.id,
        targetStarId: star2.id,
      },
    });

    expect(res.statusCode).toBe(404);
    const body = JSON.parse(res.body.toString());
    expect(body.message).toContain('No stars deploy');
  });

  it('rejects change-all target beyond max_ship_range', async () => {
    const { star1, star2 } = await seedMinimalGame();
    // star1 at (0.1, 0.1) owned by P1, star2 at (0.9, 0.9) — far beyond 0.1 range

    const [star3] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Close',
        x: 0.14,
        y: 0.14,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);

    await PlanetsRepo.insertMany([
      {
        star_id: star3.id,
        name: 'Close-1',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 50,
        troops: 0,
      },
    ]);

    // P1 sets star1's deployment target to star3 (within range)
    await StarsRepo.updateColumn(star1.id, 'deployment_target_star_id', star3.id);

    // Now try to redirect all deployments from star3 to star2 (beyond range)
    const res = await app.inject({
      method: 'POST',
      url: '/api/change_all_deployment_targets',
      payload: {
        currentPlayer: 1,
        fromStarId: star3.id,
        targetStarId: star2.id,
      },
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body.toString());
    expect(body.message).toMatch(/beyond maximum ship range/i);

    // star1's deployment target should remain unchanged
    const stars = await StarsRepo.getAll();
    const s1 = stars.find((s: any) => s.id === star1.id);
    expect(s1?.deployment_target_star_id).toBe(star3.id);
  });
});
