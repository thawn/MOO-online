import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildApp, seedMinimalGame, PlayersRepo, PlanetsRepo } from './integrationFixtures.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import type { FastifyInstance } from 'fastify';

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

function setupApp(): Promise<FastifyInstance> {
  return buildApp() as unknown as Promise<FastifyInstance>;
}

describe('POST /api/send_gift', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;

  beforeEach(async () => {
    app = await setupApp();
    await seedMinimalGame();
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 5000);
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 2000);
    await DiplomaticStatesRepo.ensureExists(1, 2);
    await DiplomaticStatesRepo.ensureExists(2, 1);
  });

  afterEach(async () => {
    await app.close();
  });

  it('transfers credits, updates standing, and creates no treaty', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/send_gift',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        sweeteners: { credits: 500, techIds: [], planetIds: [] },
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.standingDelta).toBeGreaterThan(0);
    expect((await PlayersRepo.getById(1))!.credits).toBeCloseTo(4500);
    expect((await PlayersRepo.getById(2))!.credits).toBeCloseTo(2500);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
    expect(await TreatiesRepo.getStandingImprovedTurn(1, 2)).toBeGreaterThan(0);
  });

  it('transfers technology, marks it shared, and grants it to the recipient', async () => {
    const allTechs = await TechRepo.getAll();
    const tech = allTechs.filter((t) => t.level === 2)[0];
    await PlayerTechsRepo.addTech(1, tech.id);
    const before = await DiplomaticStatesRepo.getStanding(2, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/send_gift',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        sweeteners: { credits: 0, techIds: [tech.id], planetIds: [] },
      },
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).standingDelta).toBeGreaterThan(0);
    expect(await PlayerTechsRepo.getPlayerTechs(2)).toContain(tech.id);
    expect(await DiplomaticStatesRepo.hasSharedTech(1, 2, tech.id)).toBe(true);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBeGreaterThan(before);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
  });

  it('transfers a planet and applies standing again', async () => {
    const owned = await PlanetsRepo.getByOwner(1);
    const starId = owned[0].star_id;
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Colony',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 10,
        troops: 0,
      },
    ]);
    const colony = (await PlanetsRepo.getByOwner(1)).find((p) => p.name === 'Colony')!;

    const res = await app.inject({
      method: 'POST',
      url: '/api/send_gift',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        sweeteners: { credits: 0, techIds: [], planetIds: [colony.id] },
      },
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).standingDelta).toBeGreaterThan(0);
    expect((await PlanetsRepo.getById(colony.id))?.owner_id).toBe(2);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
  });

  it('rejects an empty gift', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/send_gift',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        sweeteners: { credits: 0, techIds: [], planetIds: [] },
      },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('at least one');
  });

  it('rejects untransferable assets', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/send_gift',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        sweeteners: { credits: 0, techIds: [999999], planetIds: [] },
      },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('not transferable');
  });

  it('rejects a credit gift larger than the player balance', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/send_gift',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        sweeteners: { credits: 10000, techIds: [], planetIds: [] },
      },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).message).toContain('only 5000 available');
  });

  it('requires Diplomatic Protocols (Sociology level 1)', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'diplomacy_enabled', 0);
    const res = await app.inject({
      method: 'POST',
      url: '/api/send_gift',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        sweeteners: { credits: 50, techIds: [], planetIds: [] },
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it("clears star deployment attack orders when a gifted planet is the giver's last at that star", async () => {
    const stars = await StarsRepo.getAll();
    const [extraStar] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Frontier',
        x: 0.5,
        y: 0.5,
        deployment_target_star_id: stars[1].id,
        deployment_attack_targets: '2',
        defend_only_owners: '',
      },
    ]);
    await PlanetsRepo.insertMany([
      {
        star_id: extraStar.id,
        name: 'Frontier Colony',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 10,
        troops: 0,
      },
    ]);
    const colony = (await PlanetsRepo.getByOwner(1)).find(
      (planet) => planet.name === 'Frontier Colony'
    )!;
    await StarsRepo.setPdAttackTargets(extraStar.id, 1, [2]);

    const res = await app.inject({
      method: 'POST',
      url: '/api/send_gift',
      payload: {
        currentPlayer: 1,
        opponentId: 2,
        sweeteners: { credits: 0, techIds: [], planetIds: [colony.id] },
      },
    });
    expect(res.statusCode).toBe(200);

    const starAfter = (await StarsRepo.getAll()).find((star) => star.id === extraStar.id)!;
    expect(starAfter.deployment_target_star_id).toBeNull();
    expect(starAfter.deployment_attack_targets).toBeNull();
    expect(starAfter.pd_attack_targets ?? '').not.toContain('1');
  });
});
