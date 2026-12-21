import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';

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

import {
  buildApp,
  StarsRepo,
  ShipsRepo,
  ShipDesignsRepo,
  PlanetsRepo,
  PlayersRepo,
  ShipBuildQueueRepo,
} from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';

async function setup() {
  await PlayersRepo.createPlayers(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);
  const [origin, target] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Origin',
      x: 0.1,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'yellow',
      name: 'Target',
      x: 0.12,
      y: 0.12,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);
  await PlanetsRepo.insertMany([
    {
      star_id: origin.id,
      name: 'Home',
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
      star_id: target.id,
      name: 'Betaworld',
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
  const [planet] = await PlanetsRepo.getByOwner(1);
  const destroyer = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Destroyer')!;
  return { origin, target, planet, destroyer };
}

async function setupNag() {
  await DiplomaticStatesRepo.ensureExists(1, 2);
  await DiplomaticStatesRepo.modifyStanding(1, 2, 50);
  await DiplomaticStatesRepo.ensureExists(2, 1);
  await DiplomaticStatesRepo.modifyStanding(2, 1, 50);
  await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
}

describe('deployment attack targets', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('persists target_owner_ids when setting deployment targets and applies them on repeat', async () => {
    const { origin, target, planet, destroyer } = await setup();
    await setupNag();
    const setRes = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: {
        currentPlayer: 1,
        star_id: origin.id,
        target_star_id: target.id,
        target_owner_ids: [2],
      },
    });
    expect(setRes.statusCode).toBe(200);
    let star = (await StarsRepo.getAll()).find((s) => s.id === origin.id);
    expect(star?.deployment_target_star_id).toBe(target.id);
    expect(star?.deployment_attack_targets).toBe('2');

    await ShipBuildQueueRepo.enqueue(planet.id, destroyer.id);
    const repeatRes = await app.inject({
      method: 'POST',
      url: '/api/repeat_queue_item',
      payload: { currentPlayer: 1, star_id: origin.id },
    });
    expect(repeatRes.statusCode).toBe(200);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();

    const clearRes = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: { currentPlayer: 1, star_id: origin.id, target_star_id: null },
    });
    expect(clearRes.statusCode).toBe(200);
    star = (await StarsRepo.getAll()).find((s) => s.id === origin.id);
    expect(star?.deployment_target_star_id).toBeNull();
    expect(star?.deployment_attack_targets).toBeNull();
  });

  it('rejects target_owner_ids that are not present at the target star', async () => {
    const { origin, target } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: {
        currentPlayer: 1,
        star_id: origin.id,
        target_star_id: target.id,
        target_owner_ids: [9],
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('defaults to engage nobody when setting a deployment target without targets', async () => {
    const { origin, target } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/set_deployment_target',
      payload: { currentPlayer: 1, star_id: origin.id, target_star_id: target.id },
    });
    expect(res.statusCode).toBe(200);
    const star = (await StarsRepo.getAll()).find((s) => s.id === origin.id);
    expect(star?.deployment_attack_targets).toBe('');
  });

  it('queues an armed ship with a legacy null deployment order without attacking', async () => {
    const { origin, target, destroyer } = await setup();
    await setupNag();
    await StarsRepo.updateColumn(origin.id, 'deployment_target_star_id', target.id);
    const res = await app.inject({
      method: 'POST',
      url: '/api/build_ship',
      payload: { currentPlayer: 1, star_id: origin.id, design_id: destroyer.id },
    });
    expect(res.statusCode).toBe(200);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
  });

  it('breaks only selected protected targets and persists the chosen order', async () => {
    const { origin, target, destroyer } = await setup();
    await setupNag();
    await StarsRepo.updateColumn(origin.id, 'deployment_target_star_id', target.id);
    const res = await app.inject({
      method: 'POST',
      url: '/api/build_ship',
      payload: {
        currentPlayer: 1,
        star_id: origin.id,
        design_id: destroyer.id,
        target_owner_ids: [],
      },
    });
    expect(res.statusCode).toBe(200);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
    const star = (await StarsRepo.getAll()).find((s) => s.id === origin.id);
    expect(star?.deployment_attack_targets).toBe('');

    // Next armed ship uses the stored empty order and does not prompt again.
    const second = await app.inject({
      method: 'POST',
      url: '/api/build_ship',
      payload: { currentPlayer: 1, star_id: origin.id, design_id: destroyer.id },
    });
    expect(second.statusCode).toBe(200);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
  });

  it('breaks the NAP when the protected owner is explicitly selected', async () => {
    const { origin, target, destroyer } = await setup();
    await setupNag();
    await StarsRepo.updateColumn(origin.id, 'deployment_target_star_id', target.id);
    const res = await app.inject({
      method: 'POST',
      url: '/api/build_ship',
      payload: {
        currentPlayer: 1,
        star_id: origin.id,
        design_id: destroyer.id,
        target_owner_ids: [2],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
    const star = (await StarsRepo.getAll()).find((s) => s.id === origin.id);
    expect(star?.deployment_attack_targets).toBe('2');
  });

  it('persists order across change_all_deployment_targets', async () => {
    const { origin, target } = await setup();
    const [newTarget] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'NewTarget',
        x: 0.14,
        y: 0.14,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    await PlanetsRepo.insertMany([
      {
        star_id: newTarget.id,
        name: 'N3',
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
    await StarsRepo.updateColumn(origin.id, 'deployment_target_star_id', target.id);
    const res = await app.inject({
      method: 'POST',
      url: '/api/change_all_deployment_targets',
      payload: {
        currentPlayer: 1,
        fromStarId: target.id,
        targetStarId: newTarget.id,
        target_owner_ids: [2],
      },
    });
    expect(res.statusCode).toBe(200);
    const star = (await StarsRepo.getAll()).find((s) => s.id === origin.id);
    expect(star?.deployment_target_star_id).toBe(newTarget.id);
    expect(star?.deployment_attack_targets).toBe('2');
    expect((await ShipsRepo.getAll()).length).toBe(0);
  });
});
